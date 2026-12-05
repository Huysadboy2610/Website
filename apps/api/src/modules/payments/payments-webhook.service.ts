import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingStatus as PrismaBookingStatus,
  PaymentStatus as PrismaPaymentStatus,
  Prisma,
} from '@prisma/client';
import {
  BookingStatus,
  PaymentStatus,
  toVenueLocalParts,
  UserRole,
} from '@pickleslot/shared';
import { z, type ZodIssue } from 'zod';
import { PrismaService } from '../../common/prisma.service';
import type { AuthUser } from '../auth/types/auth-user.type';
import {
  EXPIRATION_SCHEDULER_PORT,
  type ExpirationSchedulerPort,
} from '../bookings/ports/expiration-scheduler.port';
import { PromotionsService } from '../promotions/promotions.service';
import {
  REALTIME_BROADCASTER_PORT,
  type CourtSlotUpdatedEvent,
  type RealtimeBroadcasterPort,
} from '../realtime/ports/realtime-broadcaster.port';
import { signWebhookPayload, verifyWebhookSignature } from './hmac-signer';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(1),
  paymentCode: z.string().trim().min(1),
  status: z.enum(['SUCCEEDED', 'FAILED']),
  amountVnd: z.number().int().min(0),
  timestamp: z.number().int().optional(),
});

const simulateOutcomeSchema = z.enum(['SUCCEEDED', 'FAILED', 'DUPLICATE_X3']);

export type SimulateOutcome = z.infer<typeof simulateOutcomeSchema>;

export interface WebhookPayload {
  eventId: string;
  paymentCode: string;
  status: 'SUCCEEDED' | 'FAILED';
  amountVnd: number;
  timestamp?: number;
}

export interface HandleWebhookInput {
  rawBody: Buffer | undefined;
  signature?: string;
  timestamp?: string;
  parsedBody: unknown;
}

export interface WebhookHandleResult {
  ok: true;
  idempotent: boolean;
  eventId: string;
  resultStatus?: string;
  bookingStatus?: BookingStatus;
  paymentStatus?: PaymentStatus;
}

interface LockedBookingRow {
  id: string;
  status: PrismaBookingStatus;
  expires_at: Date;
  venue_id: string;
  court_id: string;
  start_time: Date;
  end_time: Date;
  total_price_vnd: number;
}

interface LockedPaymentRow {
  id: string;
  status: PrismaPaymentStatus;
}

interface PostCommitActions {
  cancelExpirationBookingId?: string;
  broadcast?: CourtSlotUpdatedEvent;
}

type WebhookTxOutcome =
  | { kind: 'idempotent' }
  | { kind: 'not_found'; message: string }
  | { kind: 'amount_mismatch'; expected: number; received: number }
  | {
      kind: 'processed';
      resultStatus: string;
      bookingStatus: BookingStatus;
      paymentStatus: PaymentStatus;
      postCommit?: PostCommitActions;
    };

const RECONCILIATION_INCLUDE = {
  booking: {
    select: {
      id: true,
      code: true,
      status: true,
      startTime: true,
      endTime: true,
      totalPriceVnd: true,
      expiresAt: true,
      cancelledAt: true,
      cancelReason: true,
      court: {
        select: {
          id: true,
          name: true,
          surfaceType: true,
        },
      },
      venue: {
        select: {
          id: true,
          name: true,
          slug: true,
          ownerId: true,
          address: true,
          district: true,
          city: true,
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
    },
  },
} satisfies Prisma.PaymentTransactionInclude;

function formatZodIssues(issues: ZodIssue[]): string[] {
  return issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : 'body';
    return `${field}: ${issue.message}`;
  });
}

function isProviderEventUniqueError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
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
    return false;
  }
  const target = Array.isArray(err.meta?.target)
    ? err.meta.target.join(',')
    : `${err.meta?.target ?? ''} ${err.meta?.message ?? ''} ${err.message ?? ''}`;
  return target.includes('provider_event_id') || target.includes('webhook_events');
}

function assertValidUuid(value: string, field: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new BadRequestException(`${field} must be a valid UUID`);
  }
  return trimmed;
}

@Injectable()
export class PaymentsWebhookService {
  private readonly logger = new Logger(PaymentsWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly promotionsService: PromotionsService,
    @Inject(EXPIRATION_SCHEDULER_PORT)
    private readonly expirationScheduler: ExpirationSchedulerPort,
    @Inject(REALTIME_BROADCASTER_PORT)
    private readonly realtimeBroadcaster: RealtimeBroadcasterPort,
  ) {}

  private getWebhookSecret(): string {
    return (
      this.configService.get<string>('WEBHOOK_SECRET') ||
      process.env.WEBHOOK_SECRET ||
      ''
    );
  }

  async getMockPaymentInfo(paymentCode: string) {
    const normalizedCode = paymentCode.trim();
    if (!normalizedCode) {
      throw new NotFoundException('Payment transaction not found');
    }

    const tx = await this.prisma.paymentTransaction.findUnique({
      where: { paymentCode: normalizedCode },
      include: {
        booking: {
          include: {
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
                holdMinutes: true,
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
            promotionRedemption: {
              select: {
                id: true,
                status: true,
                discountAmountVnd: true,
              },
            },
          },
        },
      },
    });

    if (!tx) {
      throw new NotFoundException('Payment transaction not found');
    }

    const now = new Date();

    return {
      id: tx.id,
      paymentCode: tx.paymentCode,
      amountVnd: tx.amountVnd,
      provider: tx.provider,
      status: tx.status,
      paidAt: tx.paidAt,
      refundedAt: tx.refundedAt,
      expiresAt: tx.booking.expiresAt,
      now: now.toISOString(),
      booking: {
        id: tx.booking.id,
        code: tx.booking.code,
        status: tx.booking.status,
        startTime: tx.booking.startTime,
        endTime: tx.booking.endTime,
        subtotalPriceVnd: tx.booking.subtotalPriceVnd,
        discountAmountVnd: tx.booking.discountAmountVnd,
        totalPriceVnd: tx.booking.totalPriceVnd,
        expiresAt: tx.booking.expiresAt,
        confirmedAt: tx.booking.confirmedAt,
        cancelledAt: tx.booking.cancelledAt,
        cancelReason: tx.booking.cancelReason,
        priceBreakdown: tx.booking.priceBreakdown,
      },
      court: tx.booking.court,
      venue: tx.booking.venue,
      promotion: tx.booking.appliedPromotion
        ? {
            id: tx.booking.appliedPromotion.id,
            name: tx.booking.appliedPromotion.name,
            code: tx.booking.appliedPromotion.code,
            type: tx.booking.appliedPromotion.type,
            discountType: tx.booking.appliedPromotion.discountType,
            discountValue: tx.booking.appliedPromotion.discountValue,
            discountAmountVnd: tx.booking.discountAmountVnd,
            redemptionStatus: tx.booking.promotionRedemption?.status ?? null,
          }
        : null,
    };
  }

  async handleWebhook(input: HandleWebhookInput): Promise<WebhookHandleResult> {
    const secret = this.getWebhookSecret();
    const validSignature = verifyWebhookSignature(
      input.rawBody,
      input.signature,
      input.timestamp,
      secret,
    );

    if (!validSignature) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Invalid or expired webhook signature',
      });
    }

    const parsed = webhookPayloadSchema.safeParse(input.parsedBody);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const payload = parsed.data;
    const signatureValue = input.signature ?? '';

    let outcome: WebhookTxOutcome;
    try {
      outcome = await this.prisma.$transaction(
        async (tx): Promise<WebhookTxOutcome> => {
          // 1. Idempotency gate FIRST via provider_event_id UNIQUE constraint
          const eventRowId = randomUUID();
          const inserted = await tx.$queryRaw<Array<{ id: string }>>`
            INSERT INTO webhook_events (
              id,
              provider,
              provider_event_id,
              signature,
              payload,
              processed_at,
              result_status
            )
            VALUES (
              ${eventRowId}::uuid,
              'MOCK_VIETQR',
              ${payload.eventId},
              ${signatureValue},
              ${JSON.stringify(payload)}::jsonb,
              NOW(),
              'PROCESSING'
            )
            ON CONFLICT (provider_event_id) DO NOTHING
            RETURNING id
          `;

          if (inserted.length === 0) {
            return { kind: 'idempotent' };
          }

          // 2. Lookup payment transaction ID & bookingId by paymentCode (status is read only after FOR UPDATE)
          const paymentTx = await tx.paymentTransaction.findUnique({
            where: { paymentCode: payload.paymentCode },
            select: { id: true, bookingId: true },
          });

          if (!paymentTx) {
            await tx.webhookEvent.update({
              where: { id: eventRowId },
              data: { resultStatus: 'PAYMENT_NOT_FOUND' },
            });
            return {
              kind: 'not_found',
              message: `Payment transaction not found for paymentCode ${payload.paymentCode}`,
            };
          }

          // 3. Row-level lock on bookings to serialize against concurrent expiry / webhooks
          const lockedRows = await tx.$queryRaw<LockedBookingRow[]>`
            SELECT id, status, expires_at, venue_id, court_id, start_time, end_time, total_price_vnd
            FROM bookings
            WHERE id = ${paymentTx.bookingId}::uuid
            FOR UPDATE
          `;

          const booking = lockedRows[0];
          if (!booking) {
            await tx.webhookEvent.update({
              where: { id: eventRowId },
              data: { resultStatus: 'BOOKING_NOT_FOUND' },
            });
            return {
              kind: 'not_found',
              message: `Booking not found for paymentCode ${payload.paymentCode}`,
            };
          }

          // 4. Row-level lock on payment_transactions (strict bookings -> payment_transactions lock order)
          const lockedPaymentRows = await tx.$queryRaw<LockedPaymentRow[]>`
            SELECT id, status
            FROM payment_transactions
            WHERE id = ${paymentTx.id}::uuid
            FOR UPDATE
          `;

          const lockedPayment = lockedPaymentRows[0];
          if (!lockedPayment) {
            await tx.webhookEvent.update({
              where: { id: eventRowId },
              data: { resultStatus: 'PAYMENT_NOT_FOUND' },
            });
            return {
              kind: 'not_found',
              message: `Payment transaction not found for paymentCode ${payload.paymentCode}`,
            };
          }

          const currentPaymentStatus = lockedPayment.status;

          const venue = await tx.venue.findUnique({
            where: { id: booking.venue_id },
            select: { timezone: true },
          });
          const timezone = venue?.timezone ?? 'Asia/Ho_Chi_Minh';
          const localDateStr = toVenueLocalParts(
            booking.start_time,
            timezone,
          ).dateStr;
          const now = new Date();

          // Case 1: SUCCEEDED
          if (payload.status === 'SUCCEEDED') {
            if (payload.amountVnd !== booking.total_price_vnd) {
              await tx.webhookEvent.update({
                where: { id: eventRowId },
                data: { resultStatus: 'AMOUNT_MISMATCH' },
              });
              return {
                kind: 'amount_mismatch',
                expected: booking.total_price_vnd,
                received: payload.amountVnd,
              };
            }

            if (booking.status === PrismaBookingStatus.CONFIRMED) {
              await tx.webhookEvent.update({
                where: { id: eventRowId },
                data: { resultStatus: 'IGNORED_ALREADY_CONFIRMED' },
              });
              return {
                kind: 'processed',
                resultStatus: 'IGNORED_ALREADY_CONFIRMED',
                bookingStatus: BookingStatus.CONFIRMED,
                paymentStatus: currentPaymentStatus as unknown as PaymentStatus,
              };
            }

            if (
              booking.status === PrismaBookingStatus.PENDING_PAYMENT &&
              booking.expires_at.getTime() > now.getTime()
            ) {
              await tx.booking.update({
                where: { id: booking.id },
                data: {
                  status: PrismaBookingStatus.CONFIRMED,
                  confirmedAt: now,
                },
              });

              await tx.paymentTransaction.update({
                where: { id: paymentTx.id },
                data: {
                  status: PrismaPaymentStatus.SUCCEEDED,
                  paidAt: now,
                  rawPayload: payload as unknown as Prisma.InputJsonValue,
                },
              });

              await this.promotionsService.consumePromotionInTx(tx, booking.id);

              await tx.webhookEvent.update({
                where: { id: eventRowId },
                data: { resultStatus: 'CONFIRMED' },
              });

              return {
                kind: 'processed',
                resultStatus: 'CONFIRMED',
                bookingStatus: BookingStatus.CONFIRMED,
                paymentStatus: PaymentStatus.SUCCEEDED,
                postCommit: {
                  cancelExpirationBookingId: booking.id,
                  broadcast: {
                    venueId: booking.venue_id,
                    courtId: booking.court_id,
                    date: localDateStr,
                    bookingId: booking.id,
                    status: BookingStatus.CONFIRMED,
                    startTime: booking.start_time.toISOString(),
                    endTime: booking.end_time.toISOString(),
                  },
                },
              };
            }

            // Late Webhook Race: EXPIRED, CANCELLED, or PENDING_PAYMENT with expires_at <= now
            let finalBookingStatus = booking.status;
            let postCommit: PostCommitActions | undefined;

            if (booking.status === PrismaBookingStatus.PENDING_PAYMENT) {
              await tx.booking.update({
                where: { id: booking.id },
                data: {
                  status: PrismaBookingStatus.EXPIRED,
                  cancelReason: 'PAYMENT_TIMEOUT',
                  cancelledAt: now,
                },
              });
              await this.promotionsService.releasePromotionInTx(tx, booking.id);
              finalBookingStatus = PrismaBookingStatus.EXPIRED;
              postCommit = {
                cancelExpirationBookingId: booking.id,
                broadcast: {
                  venueId: booking.venue_id,
                  courtId: booking.court_id,
                  date: localDateStr,
                  bookingId: booking.id,
                  status: BookingStatus.EXPIRED,
                  startTime: booking.start_time.toISOString(),
                  endTime: booking.end_time.toISOString(),
                },
              };
            }

            if (
              currentPaymentStatus === PrismaPaymentStatus.PENDING ||
              currentPaymentStatus === PrismaPaymentStatus.FAILED
            ) {
              await tx.paymentTransaction.update({
                where: { id: lockedPayment.id },
                data: {
                  status: PrismaPaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
                  paidAt: now,
                  rawPayload: payload as unknown as Prisma.InputJsonValue,
                },
              });

              await tx.webhookEvent.update({
                where: { id: eventRowId },
                data: { resultStatus: 'LATE_PAYMENT_NEEDS_REFUND' },
              });

              return {
                kind: 'processed',
                resultStatus: 'LATE_PAYMENT_NEEDS_REFUND',
                bookingStatus: finalBookingStatus as unknown as BookingStatus,
                paymentStatus: PaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
                postCommit,
              };
            }

            const ignoredResultStatus =
              currentPaymentStatus === PrismaPaymentStatus.REFUNDED
                ? 'IGNORED_ALREADY_REFUNDED'
                : currentPaymentStatus ===
                    PrismaPaymentStatus.LATE_PAYMENT_NEEDS_REFUND
                  ? 'IGNORED_ALREADY_LATE_PAYMENT'
                  : 'IGNORED_TERMINAL_STATE';

            await tx.webhookEvent.update({
              where: { id: eventRowId },
              data: { resultStatus: ignoredResultStatus },
            });

            return {
              kind: 'processed',
              resultStatus: ignoredResultStatus,
              bookingStatus: finalBookingStatus as unknown as BookingStatus,
              paymentStatus: currentPaymentStatus as unknown as PaymentStatus,
              postCommit,
            };
          }

          // Case 2: FAILED
          if (
            booking.status === PrismaBookingStatus.PENDING_PAYMENT &&
            booking.expires_at.getTime() > now.getTime()
          ) {
            await tx.paymentTransaction.update({
              where: { id: paymentTx.id },
              data: {
                status: PrismaPaymentStatus.FAILED,
                rawPayload: payload as unknown as Prisma.InputJsonValue,
              },
            });

            await tx.booking.update({
              where: { id: booking.id },
              data: {
                status: PrismaBookingStatus.CANCELLED,
                cancelledAt: now,
                cancelReason: 'PAYMENT_FAILED',
              },
            });

            await this.promotionsService.releasePromotionInTx(tx, booking.id);

            await tx.webhookEvent.update({
              where: { id: eventRowId },
              data: { resultStatus: 'CANCELLED_PAYMENT_FAILED' },
            });

            return {
              kind: 'processed',
              resultStatus: 'CANCELLED_PAYMENT_FAILED',
              bookingStatus: BookingStatus.CANCELLED,
              paymentStatus: PaymentStatus.FAILED,
              postCommit: {
                cancelExpirationBookingId: booking.id,
                broadcast: {
                  venueId: booking.venue_id,
                  courtId: booking.court_id,
                  date: localDateStr,
                  bookingId: booking.id,
                  status: BookingStatus.CANCELLED,
                  startTime: booking.start_time.toISOString(),
                  endTime: booking.end_time.toISOString(),
                },
              },
            };
          }

          // Already CONFIRMED, EXPIRED, CANCELLED, or past hold window -> leave untouched
          await tx.webhookEvent.update({
            where: { id: eventRowId },
            data: { resultStatus: 'IGNORED_TERMINAL_STATE' },
          });

          return {
            kind: 'processed',
            resultStatus: 'IGNORED_TERMINAL_STATE',
            bookingStatus: booking.status as unknown as BookingStatus,
            paymentStatus: currentPaymentStatus as unknown as PaymentStatus,
          };
        },
        {
          maxWait: 10_000,
          timeout: 15_000,
        },
      );
    } catch (error) {
      if (isProviderEventUniqueError(error)) {
        return {
          ok: true,
          idempotent: true,
          eventId: payload.eventId,
        };
      }
      throw error;
    }

    if (outcome.kind === 'idempotent') {
      return {
        ok: true,
        idempotent: true,
        eventId: payload.eventId,
      };
    }

    if (outcome.kind === 'not_found') {
      throw new NotFoundException(outcome.message);
    }

    if (outcome.kind === 'amount_mismatch') {
      throw new BadRequestException({
        code: 'AMOUNT_MISMATCH',
        message: `Webhook amount ${outcome.received} does not match booking total ${outcome.expected}`,
      });
    }

    // Post-commit side effects (best-effort; never fail an already-committed transaction)
    if (outcome.postCommit?.cancelExpirationBookingId) {
      try {
        await this.expirationScheduler.cancelExpiration(
          outcome.postCommit.cancelExpirationBookingId,
        );
      } catch (err) {
        this.logger.warn(
          `Failed to cancel BullMQ expiration job for booking ${outcome.postCommit.cancelExpirationBookingId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (outcome.postCommit?.broadcast) {
      try {
        this.realtimeBroadcaster.broadcastCourtSlotUpdated(
          outcome.postCommit.broadcast,
        );
      } catch (err) {
        this.logger.warn(
          `Failed to broadcast realtime slot update for booking ${outcome.postCommit.broadcast.bookingId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return {
      ok: true,
      idempotent: false,
      eventId: payload.eventId,
      resultStatus: outcome.resultStatus,
      bookingStatus: outcome.bookingStatus,
      paymentStatus: outcome.paymentStatus,
    };
  }

  async simulateMockPayment(paymentCode: string, rawOutcome: unknown) {
    const parsedOutcome = simulateOutcomeSchema.safeParse(rawOutcome);
    if (!parsedOutcome.success) {
      throw new BadRequestException(
        'outcome must be one of SUCCEEDED, FAILED, or DUPLICATE_X3',
      );
    }
    const outcome = parsedOutcome.data;

    const normalizedCode = paymentCode.trim();
    const paymentTx = await this.prisma.paymentTransaction.findUnique({
      where: { paymentCode: normalizedCode },
    });

    if (!paymentTx) {
      throw new NotFoundException('Payment transaction not found');
    }

    const timestampSec = Math.floor(Date.now() / 1000);
    const parsedBody: WebhookPayload = {
      eventId: `evt-${randomUUID()}`,
      paymentCode: paymentTx.paymentCode,
      status: outcome === 'FAILED' ? 'FAILED' : 'SUCCEEDED',
      amountVnd: paymentTx.amountVnd,
      timestamp: timestampSec,
    };

    const rawBody = Buffer.from(JSON.stringify(parsedBody), 'utf8');
    const signature = signWebhookPayload(
      rawBody,
      timestampSec,
      this.getWebhookSecret(),
    );

    const webhookInput: HandleWebhookInput = {
      rawBody,
      signature,
      timestamp: String(timestampSec),
      parsedBody,
    };

    if (outcome === 'DUPLICATE_X3') {
      const attempts = await Promise.all([
        this.handleWebhook(webhookInput),
        this.handleWebhook(webhookInput),
        this.handleWebhook(webhookInput),
      ]);
      return {
        eventId: parsedBody.eventId,
        outcome,
        attempts,
      };
    }

    return this.handleWebhook(webhookInput);
  }

  async listLatePaymentAlerts(actor: AuthUser, statusFilter?: string) {
    let statusWhere: Prisma.EnumPaymentStatusFilter;

    if (statusFilter && statusFilter.trim().length > 0) {
      const normalized = statusFilter.trim().toUpperCase();
      if (
        normalized !== PrismaPaymentStatus.LATE_PAYMENT_NEEDS_REFUND &&
        normalized !== PrismaPaymentStatus.REFUNDED
      ) {
        throw new BadRequestException(
          `Invalid reconciliation status filter: ${statusFilter}`,
        );
      }
      statusWhere = { equals: normalized as PrismaPaymentStatus };
    } else {
      statusWhere = {
        in: [
          PrismaPaymentStatus.LATE_PAYMENT_NEEDS_REFUND,
          PrismaPaymentStatus.REFUNDED,
        ],
      };
    }

    const where: Prisma.PaymentTransactionWhereInput = {
      status: statusWhere,
    };

    if (actor.role === UserRole.OWNER) {
      where.booking = {
        venue: {
          ownerId: actor.id,
        },
      };
    } else if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Insufficient permissions');
    }

    return this.prisma.paymentTransaction.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: RECONCILIATION_INCLUDE,
    });
  }

  async markLatePaymentRefunded(txId: string) {
    const normalizedId = assertValidUuid(txId, 'txId');

    return this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<LockedPaymentRow[]>`
          SELECT id, status
          FROM payment_transactions
          WHERE id = ${normalizedId}::uuid
          FOR UPDATE
        `;

        const locked = lockedRows[0];
        if (!locked) {
          throw new NotFoundException('Payment transaction not found');
        }

        if (locked.status !== PrismaPaymentStatus.LATE_PAYMENT_NEEDS_REFUND) {
          throw new BadRequestException({
            code: 'INVALID_PAYMENT_STATUS',
            message: `Cannot mark payment as refunded from status ${locked.status}`,
          });
        }

        return tx.paymentTransaction.update({
          where: { id: normalizedId },
          data: {
            status: PrismaPaymentStatus.REFUNDED,
            refundedAt: new Date(),
          },
          include: RECONCILIATION_INCLUDE,
        });
      },
      {
        maxWait: 10_000,
        timeout: 15_000,
      },
    );
  }
}
