import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus as PrismaBookingStatus,
  PaymentStatus as PrismaPaymentStatus,
  Prisma,
  RedemptionStatus as PrismaRedemptionStatus,
  VenueStatus as PrismaVenueStatus,
} from '@prisma/client';
import {
  BookingStatus,
  createBookingSchema,
  DayType,
  splitIntoThirtyMinBuckets,
  toVenueLocalParts,
  UserRole,
} from '@pickleslot/shared';
import type { ZodIssue } from 'zod';
import { PrismaService } from '../../common/prisma.service';
import type { AuthUser } from '../auth/types/auth-user.type';
import { PromotionsService } from '../promotions/promotions.service';
import {
  REALTIME_BROADCASTER_PORT,
  type RealtimeBroadcasterPort,
} from '../realtime/ports/realtime-broadcaster.port';
import {
  calculateSlotPrice,
  parseTimeToMinutes,
} from '../venues/pricing-calculator';
import {
  EXPIRATION_SCHEDULER_PORT,
  type ExpirationSchedulerPort,
} from './ports/expiration-scheduler.port';
import {
  SLOT_LOCK_PORT,
  type SlotLockPort,
} from './ports/slot-lock.port';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLOT_LOCK_TTL_MS = 5_000;
const CUSTOMER_CANCEL_CUTOFF_MS = 2 * 60 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const BOOKING_DETAIL_INCLUDE = {
  court: {
    select: {
      id: true,
      name: true,
      surfaceType: true,
      venueId: true,
    },
  },
  venue: {
    select: {
      id: true,
      name: true,
      slug: true,
      address: true,
      district: true,
      city: true,
      timezone: true,
      ownerId: true,
      openTime: true,
      closeTime: true,
      holdMinutes: true,
    },
  },
  customer: {
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
    },
  },
  appliedPromotion: {
    select: {
      id: true,
      name: true,
      code: true,
      type: true,
      discountType: true,
      discountValue: true,
    },
  },
  promotionRedemption: true,
  paymentTransaction: true,
} satisfies Prisma.BookingInclude;

export type BookingRecord = Prisma.BookingGetPayload<{
  include: typeof BOOKING_DETAIL_INCLUDE;
}>;

export type BookingWithPayment = BookingRecord & {
  idempotent?: boolean;
};

export interface HoldSlotInput {
  customerId: string;
  courtId: string;
  startTime: string;
  endTime: string;
  voucherCode?: string;
  idempotencyKey?: string;
}

export interface ListBookingsFilter {
  status?: string;
  venueId?: string;
  customerId?: string;
  search?: string;
}

interface LockedBookingRow {
  id: string;
  status: PrismaBookingStatus;
  start_time: Date;
}

interface ExpiredBookingRow {
  id: string;
  venue_id: string;
  court_id: string;
  start_time: Date;
  end_time: Date;
}

function formatZodIssues(issues: ZodIssue[]): string[] {
  return issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : 'body';
    return `${field}: ${issue.message}`;
  });
}

function assertValidUuid(value: string, field: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new BadRequestException(`${field} must be a valid UUID`);
  }
  return trimmed;
}

function parseBookingStatusFilter(status?: string): PrismaBookingStatus | undefined {
  if (!status || status.trim().length === 0) {
    return undefined;
  }
  const normalized = status.trim().toUpperCase();
  if (!Object.values(BookingStatus).includes(normalized as BookingStatus)) {
    throw new BadRequestException(`Invalid booking status filter: ${status}`);
  }
  return normalized as PrismaBookingStatus;
}

function randomCodeSuffix(length: number): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function generateBookingCode(now: Date): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  return `PKB-${yy}${mm}${dd}-${randomCodeSuffix(4)}`;
}

function generatePaymentCode(now: Date): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  return `PAY-${yy}${mm}${dd}-${suffix}`;
}

function isExclusionViolationError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as {
    code?: string;
    message?: string;
    meta?: { code?: string; message?: string; database_error?: string };
  };

  if (err.code === '23P01' || err.meta?.code === '23P01') {
    return true;
  }

  const combined = `${err.message ?? ''} ${err.meta?.message ?? ''} ${err.meta?.database_error ?? ''}`;
  return (
    combined.includes('23P01') ||
    combined.includes('bookings_no_overlapping_active_slots') ||
    combined.toLowerCase().includes('exclusion constraint')
  );
}

function isUniqueConstraintError(error: unknown): {
  matched: boolean;
  target: string;
} {
  if (typeof error !== 'object' || error === null) {
    return { matched: false, target: '' };
  }
  const err = error as {
    code?: string;
    message?: string;
    meta?: { code?: string; target?: string | string[]; message?: string };
  };

  const isUnique =
    err.code === 'P2002' ||
    err.code === '23505' ||
    (err.code === 'P2010' && err.meta?.code === '23505');

  if (!isUnique) {
    return { matched: false, target: '' };
  }

  const rawTarget = Array.isArray(err.meta?.target)
    ? err.meta.target.join(',')
    : `${err.meta?.target ?? ''} ${err.meta?.message ?? ''} ${err.message ?? ''}`;

  return { matched: true, target: rawTarget };
}

@Injectable()
export class BookingEngineService {
  private readonly logger = new Logger(BookingEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly promotionsService: PromotionsService,
    @Inject(SLOT_LOCK_PORT) private readonly slotLock: SlotLockPort,
    @Inject(EXPIRATION_SCHEDULER_PORT)
    private readonly expirationScheduler: ExpirationSchedulerPort,
    @Inject(REALTIME_BROADCASTER_PORT)
    private readonly realtimeBroadcaster: RealtimeBroadcasterPort,
  ) {}

  async holdSlot(input: HoldSlotInput): Promise<BookingWithPayment> {
    const customerId = assertValidUuid(input.customerId, 'customerId');

    const parsed = createBookingSchema.safeParse({
      courtId: input.courtId,
      startTime: input.startTime,
      endTime: input.endTime,
      voucherCode: input.voucherCode,
    });
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const { courtId, startTime, endTime } = parsed.data;
    // Task 1 normalization: empty string voucherCode is treated as absent
    const voucherCode =
      parsed.data.voucherCode && parsed.data.voucherCode.length > 0
        ? parsed.data.voucherCode
        : undefined;
    const idempotencyKey = input.idempotencyKey?.trim() || undefined;

    let buckets: number[];
    try {
      buckets = splitIntoThirtyMinBuckets(startTime, endTime);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid booking time range',
      );
    }

    const startDate = new Date(startTime);
    const endDate = new Date(endTime);
    if (startDate.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'START_TIME_IN_PAST',
        message: 'Booking start time must be in the future',
      });
    }

    // 2. Fast idempotency lookup before acquiring locks
    if (idempotencyKey) {
      const existing = await this.prisma.booking.findUnique({
        where: {
          customerId_idempotencyKey: {
            customerId,
            idempotencyKey,
          },
        },
        include: BOOKING_DETAIL_INCLUDE,
      });
      if (existing) {
        return { ...existing, idempotent: true };
      }
    }

    // 3. Load court + venue + pricing rules and validate venue operating hours in venue.timezone
    const court = await this.prisma.court.findUnique({
      where: { id: courtId },
      include: {
        venue: {
          include: {
            pricingRules: true,
          },
        },
      },
    });

    if (!court) {
      throw new NotFoundException('Court not found');
    }
    if (!court.isActive) {
      throw new BadRequestException({
        code: 'COURT_INACTIVE',
        message: 'Court is currently inactive',
      });
    }
    if (court.venue.status !== PrismaVenueStatus.APPROVED) {
      throw new BadRequestException({
        code: 'VENUE_NOT_APPROVED',
        message: 'Venue is not approved for booking',
      });
    }

    const venue = court.venue;
    const openMin = parseTimeToMinutes(venue.openTime);
    const closeMin = parseTimeToMinutes(venue.closeTime);

    for (const bucketEpoch of buckets) {
      const local = toVenueLocalParts(new Date(bucketEpoch * 1000), venue.timezone);
      if (local.minutesFromMidnight < openMin || local.minutesFromMidnight + 30 > closeMin) {
        throw new BadRequestException({
          code: 'OUTSIDE_OPERATING_HOURS',
          message: `Requested slot falls outside venue operating hours (${venue.openTime}-${venue.closeTime} ${venue.timezone})`,
        });
      }
    }

    const localDateStr = toVenueLocalParts(startDate, venue.timezone).dateStr;

    // 4. Layer 1 — Redis Lock (Fast-Fail) acquired BEFORE opening any DB transaction
    const lockHandle = await this.slotLock.acquire(court.id, buckets, SLOT_LOCK_TTL_MS);
    if (!lockHandle) {
      throw new ConflictException({
        code: 'SLOT_BEING_HELD',
        message: 'Khung giờ vừa có người giữ chỗ, vui lòng chọn khung khác',
      });
    }

    // 5. Layer 2 — PostgreSQL Transaction (Source of Truth)
    let createdBooking: BookingWithPayment;
    let isIdempotentReplay = false;

    try {
      createdBooking = await this.prisma.$transaction(
        async (tx) => {
          const overlappingBlocks = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id
            FROM court_blocks
            WHERE court_id = ${court.id}::uuid
              AND time_range && tstzrange(${startDate}::timestamptz, ${endDate}::timestamptz, '[)')
            LIMIT 1
          `;

          if (overlappingBlocks.length > 0) {
            throw new ConflictException({
              code: 'SLOT_BLOCKED',
              message: 'Khung giờ này hiện đang bị khóa bảo trì hoặc sự kiện',
            });
          }

          const { subtotalVnd: subtotalPriceVnd, breakdown: priceBreakdown } =
            calculateSlotPrice({
              startTime: startDate,
              endTime: endDate,
              timezone: venue.timezone,
              courtId: court.id,
              rules: venue.pricingRules.map((rule) => ({
                courtId: rule.courtId,
                dayType: rule.dayType as unknown as DayType,
                startTime: rule.startTime,
                endTime: rule.endTime,
                pricePerHourVnd: rule.pricePerHourVnd,
              })),
            });

          const now = new Date();
          const reserved = await this.promotionsService.reservePromotionInTx(tx, {
            venueId: venue.id,
            customerId,
            subtotalVnd: subtotalPriceVnd,
            voucherCode,
            now,
          });

          const discountAmountVnd = reserved?.discountAmountVnd ?? 0;
          const totalPriceVnd = Math.max(0, subtotalPriceVnd - discountAmountVnd);

          const overrideMin = Number(process.env.BOOKING_HOLD_MINUTES_OVERRIDE);
          const holdMinutes =
            Number.isFinite(overrideMin) && overrideMin > 0
              ? overrideMin
              : venue.holdMinutes;
          const expiresAt = new Date(now.getTime() + holdMinutes * 60_000);
          const bookingCode = generateBookingCode(now);

          const isInstantConfirm = totalPriceVnd === 0;

          const booking = await tx.booking.create({
            data: {
              code: bookingCode,
              courtId: court.id,
              venueId: venue.id,
              customerId,
              startTime: startDate,
              endTime: endDate,
              subtotalPriceVnd,
              discountAmountVnd,
              totalPriceVnd,
              appliedPromotionId: reserved?.promotionId ?? null,
              priceBreakdown: priceBreakdown as unknown as Prisma.InputJsonValue,
              status: isInstantConfirm
                ? PrismaBookingStatus.CONFIRMED
                : PrismaBookingStatus.PENDING_PAYMENT,
              expiresAt: isInstantConfirm ? now : expiresAt,
              confirmedAt: isInstantConfirm ? now : null,
              idempotencyKey: idempotencyKey ?? null,
            },
          });

          if (reserved) {
            await tx.promotionRedemption.create({
              data: {
                promotionId: reserved.promotionId,
                bookingId: booking.id,
                customerId,
                discountAmountVnd,
                status: isInstantConfirm
                  ? PrismaRedemptionStatus.CONSUMED
                  : PrismaRedemptionStatus.RESERVED,
              },
            });
          }

          if (!isInstantConfirm) {
            await tx.paymentTransaction.create({
              data: {
                bookingId: booking.id,
                paymentCode: generatePaymentCode(now),
                amountVnd: totalPriceVnd,
                provider: 'MOCK_VIETQR',
                status: PrismaPaymentStatus.PENDING,
              },
            });
          }

          return tx.booking.findUniqueOrThrow({
            where: { id: booking.id },
            include: BOOKING_DETAIL_INCLUDE,
          });
        },
        {
          maxWait: 10_000,
          timeout: 15_000,
        },
      );
    } catch (error) {
      if (isExclusionViolationError(error)) {
        if (idempotencyKey) {
          const existing = await this.prisma.booking.findUnique({
            where: {
              customerId_idempotencyKey: {
                customerId,
                idempotencyKey,
              },
            },
            include: BOOKING_DETAIL_INCLUDE,
          });
          if (existing) {
            createdBooking = { ...existing, idempotent: true };
            isIdempotentReplay = true;
          } else {
            throw new ConflictException({
              code: 'SLOT_ALREADY_TAKEN',
              message: 'Khung giờ này đã có người đặt',
            });
          }
        } else {
          throw new ConflictException({
            code: 'SLOT_ALREADY_TAKEN',
            message: 'Khung giờ này đã có người đặt',
          });
        }
      } else {
        const uniqueErr = isUniqueConstraintError(error);
        if (uniqueErr.matched && idempotencyKey) {
          const existing = await this.prisma.booking.findUnique({
            where: {
              customerId_idempotencyKey: {
                customerId,
                idempotencyKey,
              },
            },
            include: BOOKING_DETAIL_INCLUDE,
          });
          if (existing) {
            createdBooking = { ...existing, idempotent: true };
            isIdempotentReplay = true;
          } else {
            throw error;
          }
        } else {
          throw error;
        }
      }
    } finally {
      try {
        await this.slotLock.release(lockHandle);
      } catch (releaseErr) {
        this.logger.warn(
          `Failed to release Redis slot lock for court ${court.id} (will auto-expire in ${SLOT_LOCK_TTL_MS}ms): ${releaseErr instanceof Error ? releaseErr.message : String(releaseErr)}`,
        );
      }
    }

    // 6. Post-Commit (AFTER DB commit & Redis lock released)
    if (!isIdempotentReplay) {
      if (createdBooking.status === PrismaBookingStatus.PENDING_PAYMENT) {
        try {
          await this.expirationScheduler.scheduleExpiration(
            createdBooking.id,
            createdBooking.expiresAt,
          );
        } catch (scheduleErr) {
          this.logger.error(
            `Failed to schedule BullMQ expiration for booking ${createdBooking.id} (BookingSweeperCron safety net will expire it): ${scheduleErr instanceof Error ? scheduleErr.message : String(scheduleErr)}`,
          );
        }
      }

      try {
        this.realtimeBroadcaster.broadcastCourtSlotUpdated({
          venueId: createdBooking.venueId,
          courtId: createdBooking.courtId,
          date: localDateStr,
          bookingId: createdBooking.id,
          status: createdBooking.status as unknown as BookingStatus,
          startTime: createdBooking.startTime.toISOString(),
          endTime: createdBooking.endTime.toISOString(),
        });
      } catch (broadcastErr) {
        this.logger.warn(
          `Failed to broadcast realtime update for booking ${createdBooking.id}: ${broadcastErr instanceof Error ? broadcastErr.message : String(broadcastErr)}`,
        );
      }
    }

    return createdBooking;
  }

  async cancelBooking(
    bookingId: string,
    actor: AuthUser,
    reason?: string,
  ): Promise<BookingRecord> {
    const normalizedId = assertValidUuid(bookingId, 'bookingId');

    const existing = await this.prisma.booking.findUnique({
      where: { id: normalizedId },
      include: {
        venue: {
          select: {
            id: true,
            ownerId: true,
            timezone: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Booking not found');
    }

    const trimmedReason = reason?.trim() || undefined;

    if (actor.role === UserRole.CUSTOMER) {
      if (existing.customerId !== actor.id) {
        throw new ForbiddenException('You do not have permission to cancel this booking');
      }
    } else if (actor.role === UserRole.OWNER) {
      if (existing.venue.ownerId !== actor.id) {
        throw new ForbiddenException('You do not own the venue for this booking');
      }
      if (!trimmedReason) {
        throw new BadRequestException({
          code: 'CANCEL_REASON_REQUIRED',
          message: 'Cancellation reason is required for venue owners',
        });
      }
    } else if (actor.role === UserRole.ADMIN) {
      if (!trimmedReason) {
        throw new BadRequestException({
          code: 'CANCEL_REASON_REQUIRED',
          message: 'Cancellation reason is required for admins',
        });
      }
    } else {
      throw new ForbiddenException('Unsupported role');
    }

    const cancelledBooking = await this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<LockedBookingRow[]>`
          SELECT id, status, start_time
          FROM bookings
          WHERE id = ${normalizedId}::uuid
          FOR UPDATE
        `;

        const locked = lockedRows[0];
        if (!locked) {
          throw new NotFoundException('Booking not found');
        }

        if (
          locked.status === PrismaBookingStatus.EXPIRED ||
          locked.status === PrismaBookingStatus.CANCELLED
        ) {
          throw new BadRequestException({
            code: 'BOOKING_NOT_CANCELLABLE',
            message: `Booking cannot be cancelled in status ${locked.status}`,
          });
        }

        if (
          actor.role === UserRole.CUSTOMER &&
          locked.status === PrismaBookingStatus.CONFIRMED &&
          locked.start_time.getTime() - Date.now() < CUSTOMER_CANCEL_CUTOFF_MS
        ) {
          throw new BadRequestException({
            code: 'CANCELLATION_WINDOW_PASSED',
            message:
              'Confirmed bookings can only be cancelled at least 2 hours before start time',
          });
        }

        const now = new Date();

        await tx.booking.update({
          where: { id: normalizedId },
          data: {
            status: PrismaBookingStatus.CANCELLED,
            cancelledAt: now,
            cancelReason: trimmedReason ?? null,
          },
        });

        if (locked.status === PrismaBookingStatus.CONFIRMED) {
          await tx.paymentTransaction.updateMany({
            where: { bookingId: normalizedId },
            data: {
              status: PrismaPaymentStatus.REFUNDED,
              refundedAt: now,
            },
          });
        } else if (locked.status === PrismaBookingStatus.PENDING_PAYMENT) {
          await tx.paymentTransaction.updateMany({
            where: { bookingId: normalizedId },
            data: {
              status: PrismaPaymentStatus.FAILED,
            },
          });
        }

        await this.promotionsService.releasePromotionInTx(tx, normalizedId);

        return tx.booking.findUniqueOrThrow({
          where: { id: normalizedId },
          include: BOOKING_DETAIL_INCLUDE,
        });
      },
      {
        maxWait: 10_000,
        timeout: 15_000,
      },
    );

    // Post-commit side effects
    try {
      await this.expirationScheduler.cancelExpiration(cancelledBooking.id);
    } catch (cancelJobErr) {
      this.logger.warn(
        `Failed to cancel BullMQ expiration job for booking ${cancelledBooking.id} (expireBooking is idempotent): ${cancelJobErr instanceof Error ? cancelJobErr.message : String(cancelJobErr)}`,
      );
    }

    const localDateStr = toVenueLocalParts(
      cancelledBooking.startTime,
      cancelledBooking.venue.timezone,
    ).dateStr;

    try {
      this.realtimeBroadcaster.broadcastCourtSlotUpdated({
        venueId: cancelledBooking.venueId,
        courtId: cancelledBooking.courtId,
        date: localDateStr,
        bookingId: cancelledBooking.id,
        status: BookingStatus.CANCELLED,
        startTime: cancelledBooking.startTime.toISOString(),
        endTime: cancelledBooking.endTime.toISOString(),
      });
    } catch (broadcastErr) {
      this.logger.warn(
        `Failed to broadcast realtime cancellation for booking ${cancelledBooking.id}: ${broadcastErr instanceof Error ? broadcastErr.message : String(broadcastErr)}`,
      );
    }

    return cancelledBooking;
  }

  async expireBooking(bookingId: string): Promise<boolean> {
    const normalizedId = assertValidUuid(bookingId, 'bookingId');

    const expiredInfo = await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<ExpiredBookingRow[]>`
          UPDATE bookings
          SET status = 'EXPIRED'::"BookingStatus",
              cancel_reason = 'PAYMENT_TIMEOUT',
              cancelled_at = NOW(),
              updated_at = NOW()
          WHERE id = ${normalizedId}::uuid
            AND status = 'PENDING_PAYMENT'::"BookingStatus"
            AND expires_at <= NOW()
          RETURNING id, venue_id, court_id, start_time, end_time
        `;

        const row = rows[0];
        if (!row) {
          return null;
        }

        await tx.paymentTransaction.updateMany({
          where: {
            bookingId: normalizedId,
            status: PrismaPaymentStatus.PENDING,
          },
          data: {
            status: PrismaPaymentStatus.FAILED,
          },
        });

        await this.promotionsService.releasePromotionInTx(tx, normalizedId);

        const venue = await tx.venue.findUnique({
          where: { id: row.venue_id },
          select: { timezone: true },
        });

        return {
          ...row,
          timezone: venue?.timezone ?? 'Asia/Ho_Chi_Minh',
        };
      },
      {
        maxWait: 10_000,
        timeout: 15_000,
      },
    );

    if (!expiredInfo) {
      return false;
    }

    const localDateStr = toVenueLocalParts(
      expiredInfo.start_time,
      expiredInfo.timezone,
    ).dateStr;

    try {
      this.realtimeBroadcaster.broadcastCourtSlotUpdated({
        venueId: expiredInfo.venue_id,
        courtId: expiredInfo.court_id,
        date: localDateStr,
        bookingId: expiredInfo.id,
        status: BookingStatus.EXPIRED,
        startTime: expiredInfo.start_time.toISOString(),
        endTime: expiredInfo.end_time.toISOString(),
      });
    } catch (broadcastErr) {
      this.logger.warn(
        `Failed to broadcast realtime expiration for booking ${expiredInfo.id}: ${broadcastErr instanceof Error ? broadcastErr.message : String(broadcastErr)}`,
      );
    }

    return true;
  }

  async sweepExpiredBookings(batchSize = 50): Promise<number> {
    const safeBatchSize = Math.max(1, Math.min(500, Math.floor(batchSize)));
    const candidates = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM bookings
      WHERE status = 'PENDING_PAYMENT'::"BookingStatus"
        AND expires_at <= NOW()
      ORDER BY expires_at ASC
      LIMIT ${safeBatchSize}
    `;

    let expiredCount = 0;
    for (const candidate of candidates) {
      const didExpire = await this.expireBooking(candidate.id);
      if (didExpire) {
        expiredCount += 1;
      }
    }

    return expiredCount;
  }

  async getBookingById(bookingId: string, actor: AuthUser): Promise<BookingRecord> {
    const normalizedId = assertValidUuid(bookingId, 'bookingId');

    const booking = await this.prisma.booking.findUnique({
      where: { id: normalizedId },
      include: BOOKING_DETAIL_INCLUDE,
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const isAdmin = actor.role === UserRole.ADMIN;
    const isCustomerOwner = booking.customerId === actor.id;
    const isVenueOwner =
      actor.role === UserRole.OWNER && booking.venue.ownerId === actor.id;

    if (!isAdmin && !isCustomerOwner && !isVenueOwner) {
      throw new ForbiddenException('You do not have permission to view this booking');
    }

    return booking;
  }

  async listMyBookings(actor: AuthUser, status?: string): Promise<BookingRecord[]> {
    const parsedStatus = parseBookingStatusFilter(status);

    return this.prisma.booking.findMany({
      where: {
        customerId: actor.id,
        ...(parsedStatus ? { status: parsedStatus } : {}),
      },
      include: BOOKING_DETAIL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async listOwnerBookings(
    actor: AuthUser,
    filters?: ListBookingsFilter,
  ): Promise<BookingRecord[]> {
    const parsedStatus = parseBookingStatusFilter(filters?.status);
    const where: Prisma.BookingWhereInput = {
      ...(parsedStatus ? { status: parsedStatus } : {}),
    };

    if (filters?.venueId && filters.venueId.trim().length > 0) {
      const venueId = assertValidUuid(filters.venueId, 'venueId');
      const venue = await this.prisma.venue.findUnique({
        where: { id: venueId },
        select: { id: true, ownerId: true },
      });
      if (!venue) {
        throw new NotFoundException('Venue not found');
      }
      if (actor.role !== UserRole.ADMIN && venue.ownerId !== actor.id) {
        throw new ForbiddenException('You do not own this venue');
      }
      where.venueId = venueId;
    } else if (actor.role !== UserRole.ADMIN) {
      where.venue = { ownerId: actor.id };
    }

    return this.prisma.booking.findMany({
      where,
      include: BOOKING_DETAIL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async listAdminBookings(filters?: ListBookingsFilter): Promise<BookingRecord[]> {
    const parsedStatus = parseBookingStatusFilter(filters?.status);
    const where: Prisma.BookingWhereInput = {
      ...(parsedStatus ? { status: parsedStatus } : {}),
    };

    if (filters?.venueId && filters.venueId.trim().length > 0) {
      where.venueId = assertValidUuid(filters.venueId, 'venueId');
    }

    if (filters?.customerId && filters.customerId.trim().length > 0) {
      where.customerId = assertValidUuid(filters.customerId, 'customerId');
    }

    if (filters?.search && filters.search.trim().length > 0) {
      const term = filters.search.trim();
      where.OR = [
        { code: { contains: term, mode: 'insensitive' } },
        { customer: { email: { contains: term, mode: 'insensitive' } } },
        { customer: { fullName: { contains: term, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.booking.findMany({
      where,
      include: BOOKING_DETAIL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }
}
