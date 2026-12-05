import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BlockReason as PrismaBlockReason,
  BookingStatus as PrismaBookingStatus,
  DayType as PrismaDayType,
  Prisma,
  PromotionType as PrismaPromotionType,
  SurfaceType as PrismaSurfaceType,
  VenueStatus as PrismaVenueStatus,
} from '@prisma/client';
import {
  BlockReason,
  DayType,
  SurfaceType,
  upsertPricingScheduleSchema,
  UserRole,
  VenueStatus,
} from '@pickleslot/shared';
import type { ZodIssue } from 'zod';
import { PrismaService } from '../../common/prisma.service';
import type { AuthUser } from '../auth/types/auth-user.type';
import {
  parseTimeToMinutes,
  validateScheduleCoverage,
} from './pricing-calculator';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_OFFSET_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function formatZodIssues(issues: ZodIssue[]): string[] {
  return issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : 'body';
    return `${field}: ${issue.message}`;
  });
}

function assertObjectBody(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new BadRequestException('Invalid request body');
  }
  return payload as Record<string, unknown>;
}

function requireNonEmptyString(
  input: Record<string, unknown>,
  field: string,
  minLength = 1,
): string {
  const val = input[field];
  if (typeof val !== 'string' || val.trim().length < minLength) {
    throw new BadRequestException(
      `${field} must be a string with at least ${minLength} character(s)`,
    );
  }
  return val.trim();
}

function optionalNullableString(
  input: Record<string, unknown>,
  field: string,
): string | null | undefined {
  if (input[field] === undefined) {
    return undefined;
  }
  if (input[field] === null) {
    return null;
  }
  if (typeof input[field] !== 'string') {
    throw new BadRequestException(`${field} must be a string or null`);
  }
  const trimmed = input[field].trim();
  return trimmed.length > 0 ? trimmed : null;
}

function assertValidTimezone(timezone: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    throw new BadRequestException(`Invalid IANA timezone: ${timezone}`);
  }
}

function parseIsoDateTime(value: unknown, field: string): Date {
  if (typeof value !== 'string' || !ISO_OFFSET_DATETIME_REGEX.test(value.trim())) {
    throw new BadRequestException(`${field} must be an ISO-8601 datetime with timezone offset`);
  }
  const timestamp = Date.parse(value.trim());
  if (Number.isNaN(timestamp)) {
    throw new BadRequestException(`${field} is not a valid datetime`);
  }
  return new Date(timestamp);
}

function slugifyName(name: string): string {
  const normalized = name
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized.length > 0 ? normalized : 'venue';
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

function hasFullDayCoverage(
  openTime: string,
  closeTime: string,
  pricingRules: Array<{
    courtId: string | null;
    dayType: PrismaDayType;
    startTime: string;
    endTime: string;
    pricePerHourVnd: number;
  }>,
  dayType: DayType,
): boolean {
  const dayRules = pricingRules.filter(
    (rule) => rule.courtId === null && rule.dayType === (dayType as unknown as PrismaDayType),
  );
  try {
    validateScheduleCoverage(openTime, closeTime, dayRules, true);
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class VenuesService {
  constructor(private readonly prisma: PrismaService) {}

  async listApprovedVenues(filters: {
    search?: string;
    district?: string;
    city?: string;
  }) {
    const where: Prisma.VenueWhereInput = {
      status: PrismaVenueStatus.APPROVED,
    };

    if (filters.district && filters.district.trim().length > 0) {
      where.district = { contains: filters.district.trim(), mode: 'insensitive' };
    }

    if (filters.city && filters.city.trim().length > 0) {
      where.city = { contains: filters.city.trim(), mode: 'insensitive' };
    }

    if (filters.search && filters.search.trim().length > 0) {
      const search = filters.search.trim();
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { address: { contains: search, mode: 'insensitive' } },
        { district: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
      ];
    }

    const venues = await this.prisma.venue.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        courts: {
          where: { isActive: true },
          select: { id: true },
        },
        pricingRules: {
          select: {
            courtId: true,
            pricePerHourVnd: true,
          },
        },
      },
    });

    const activeCampaigns = await this.fetchActiveAutoCampaigns(
      venues.map((venue) => venue.id),
    );

    return venues.map((venue) => {
      const activeCourtIds = new Set(venue.courts.map((c) => c.id));
      const eligiblePrices = venue.pricingRules
        .filter((rule) => rule.courtId === null || activeCourtIds.has(rule.courtId))
        .map((rule) => rule.pricePerHourVnd);

      const lowestPricePerHourVnd =
        eligiblePrices.length > 0 ? Math.min(...eligiblePrices) : null;

      const venueCampaigns = activeCampaigns.filter(
        (campaign) => campaign.venueId === null || campaign.venueId === venue.id,
      );

      return {
        id: venue.id,
        name: venue.name,
        slug: venue.slug,
        address: venue.address,
        district: venue.district,
        city: venue.city,
        description: venue.description,
        openTime: venue.openTime,
        closeTime: venue.closeTime,
        timezone: venue.timezone,
        status: venue.status,
        holdMinutes: venue.holdMinutes,
        activeCourtsCount: venue.courts.length,
        lowestPricePerHourVnd,
        activeAutoCampaigns: venueCampaigns,
      };
    });
  }

  async getApprovedVenueBySlug(slug: string) {
    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      include: {
        courts: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
        pricingRules: {
          orderBy: [{ dayType: 'asc' }, { startTime: 'asc' }],
        },
      },
    });

    if (!venue || venue.status !== PrismaVenueStatus.APPROVED) {
      throw new NotFoundException('Venue not found');
    }

    const activeCourtIds = new Set(venue.courts.map((c) => c.id));
    const relevantPricingRules = venue.pricingRules.filter(
      (rule) => rule.courtId === null || activeCourtIds.has(rule.courtId),
    );
    const eligiblePrices = relevantPricingRules.map((rule) => rule.pricePerHourVnd);
    const lowestPricePerHourVnd =
      eligiblePrices.length > 0 ? Math.min(...eligiblePrices) : null;

    const activeAutoCampaigns = await this.fetchActiveAutoCampaigns([venue.id]);

    return {
      id: venue.id,
      name: venue.name,
      slug: venue.slug,
      address: venue.address,
      district: venue.district,
      city: venue.city,
      description: venue.description,
      openTime: venue.openTime,
      closeTime: venue.closeTime,
      timezone: venue.timezone,
      status: venue.status,
      holdMinutes: venue.holdMinutes,
      createdAt: venue.createdAt,
      updatedAt: venue.updatedAt,
      activeCourtsCount: venue.courts.length,
      lowestPricePerHourVnd,
      courts: venue.courts,
      pricingRules: relevantPricingRules,
      activeAutoCampaigns,
    };
  }

  async listOwnerVenues(user: AuthUser) {
    const where: Prisma.VenueWhereInput =
      user.role === UserRole.ADMIN ? {} : { ownerId: user.id };

    const venues = await this.prisma.venue.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        courts: {
          orderBy: { displayOrder: 'asc' },
        },
        pricingRules: {
          orderBy: [{ dayType: 'asc' }, { startTime: 'asc' }],
        },
      },
    });

    return venues.map((venue) => ({
      ...venue,
      activeCourtsCount: venue.courts.filter((c) => c.isActive).length,
      hasWeekdayPricingCoverage: hasFullDayCoverage(
        venue.openTime,
        venue.closeTime,
        venue.pricingRules,
        DayType.WEEKDAY,
      ),
      hasWeekendPricingCoverage: hasFullDayCoverage(
        venue.openTime,
        venue.closeTime,
        venue.pricingRules,
        DayType.WEEKEND,
      ),
    }));
  }

  async createVenue(user: AuthUser, payload: unknown) {
    const input = assertObjectBody(payload);
    const name = requireNonEmptyString(input, 'name', 2);
    const address = requireNonEmptyString(input, 'address', 3);
    const district = requireNonEmptyString(input, 'district', 1);
    const city = requireNonEmptyString(input, 'city', 1);
    const description = optionalNullableString(input, 'description') ?? null;

    const openTime = requireNonEmptyString(input, 'openTime', 5);
    const closeTime = requireNonEmptyString(input, 'closeTime', 5);
    const openMin = parseTimeToMinutes(openTime);
    const closeMin = parseTimeToMinutes(closeTime);
    if (openMin >= closeMin) {
      throw new BadRequestException('openTime must be strictly before closeTime');
    }

    const timezone =
      input.timezone !== undefined
        ? requireNonEmptyString(input, 'timezone', 1)
        : 'Asia/Ho_Chi_Minh';
    assertValidTimezone(timezone);

    let holdMinutes = 10;
    if (input.holdMinutes !== undefined) {
      if (
        typeof input.holdMinutes !== 'number' ||
        !Number.isInteger(input.holdMinutes) ||
        input.holdMinutes < 1 ||
        input.holdMinutes > 60
      ) {
        throw new BadRequestException('holdMinutes must be an integer between 1 and 60');
      }
      holdMinutes = input.holdMinutes;
    }

    let slug: string;
    if (input.slug !== undefined && input.slug !== null && String(input.slug).trim() !== '') {
      if (typeof input.slug !== 'string' || !SLUG_REGEX.test(input.slug.trim())) {
        throw new BadRequestException(
          'slug must contain only lowercase alphanumeric characters and single hyphens',
        );
      }
      slug = input.slug.trim();
      const existing = await this.prisma.venue.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException('Venue slug already exists');
      }
    } else {
      slug = await this.generateUniqueSlug(slugifyName(name));
    }

    try {
      return await this.prisma.venue.create({
        data: {
          ownerId: user.id,
          name,
          slug,
          address,
          district,
          city,
          description,
          openTime,
          closeTime,
          timezone,
          status: PrismaVenueStatus.PENDING_APPROVAL,
          holdMinutes,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Venue slug already exists');
      }
      throw error;
    }
  }

  async updateVenue(venueId: string, user: AuthUser, payload: unknown) {
    const venue = await this.requireOwnedVenue(venueId, user);
    const input = assertObjectBody(payload);

    if (input.status !== undefined) {
      throw new ForbiddenException('Venue status cannot be modified via owner endpoint');
    }

    const data: Prisma.VenueUpdateInput = {};

    if (input.name !== undefined) {
      data.name = requireNonEmptyString(input, 'name', 2);
    }
    if (input.address !== undefined) {
      data.address = requireNonEmptyString(input, 'address', 3);
    }
    if (input.district !== undefined) {
      data.district = requireNonEmptyString(input, 'district', 1);
    }
    if (input.city !== undefined) {
      data.city = requireNonEmptyString(input, 'city', 1);
    }
    if (input.description !== undefined) {
      data.description = optionalNullableString(input, 'description');
    }
    if (input.timezone !== undefined) {
      const tz = requireNonEmptyString(input, 'timezone', 1);
      assertValidTimezone(tz);
      data.timezone = tz;
    }
    if (input.holdMinutes !== undefined) {
      if (
        typeof input.holdMinutes !== 'number' ||
        !Number.isInteger(input.holdMinutes) ||
        input.holdMinutes < 1 ||
        input.holdMinutes > 60
      ) {
        throw new BadRequestException('holdMinutes must be an integer between 1 and 60');
      }
      data.holdMinutes = input.holdMinutes;
    }

    const nextOpenTime =
      input.openTime !== undefined ? requireNonEmptyString(input, 'openTime', 5) : venue.openTime;
    const nextCloseTime =
      input.closeTime !== undefined
        ? requireNonEmptyString(input, 'closeTime', 5)
        : venue.closeTime;
    const hoursChanged =
      nextOpenTime !== venue.openTime || nextCloseTime !== venue.closeTime;

    if (input.openTime !== undefined || input.closeTime !== undefined) {
      const openMin = parseTimeToMinutes(nextOpenTime);
      const closeMin = parseTimeToMinutes(nextCloseTime);
      if (openMin >= closeMin) {
        throw new BadRequestException('openTime must be strictly before closeTime');
      }
      data.openTime = nextOpenTime;
      data.closeTime = nextCloseTime;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('At least one updatable field must be provided');
    }

    return this.prisma.$transaction(async (tx) => {
      if (hoursChanged && venue.status === PrismaVenueStatus.APPROVED) {
        const defaultRules = await tx.pricingRule.findMany({
          where: { venueId, courtId: null },
          select: {
            courtId: true,
            dayType: true,
            startTime: true,
            endTime: true,
            pricePerHourVnd: true,
          },
        });

        const hasFullCoverage =
          hasFullDayCoverage(nextOpenTime, nextCloseTime, defaultRules, DayType.WEEKDAY) &&
          hasFullDayCoverage(nextOpenTime, nextCloseTime, defaultRules, DayType.WEEKEND);

        if (!hasFullCoverage) {
          data.status = PrismaVenueStatus.PENDING_APPROVAL;
        }
      }

      return tx.venue.update({
        where: { id: venueId },
        data,
      });
    });
  }

  async createCourt(venueId: string, user: AuthUser, payload: unknown) {
    await this.requireOwnedVenue(venueId, user);
    const input = assertObjectBody(payload);

    const name = requireNonEmptyString(input, 'name', 1);
    const surfaceType = input.surfaceType;
    if (
      typeof surfaceType !== 'string' ||
      !Object.values(SurfaceType).includes(surfaceType as SurfaceType)
    ) {
      throw new BadRequestException('surfaceType must be INDOOR, OUTDOOR, or COVERED');
    }

    let displayOrder = 0;
    if (input.displayOrder !== undefined) {
      if (
        typeof input.displayOrder !== 'number' ||
        !Number.isInteger(input.displayOrder) ||
        input.displayOrder < 0
      ) {
        throw new BadRequestException('displayOrder must be a non-negative integer');
      }
      displayOrder = input.displayOrder;
    }

    let isActive = true;
    if (input.isActive !== undefined) {
      if (typeof input.isActive !== 'boolean') {
        throw new BadRequestException('isActive must be a boolean');
      }
      isActive = input.isActive;
    }

    return this.prisma.court.create({
      data: {
        venueId,
        name,
        surfaceType: surfaceType as unknown as PrismaSurfaceType,
        displayOrder,
        isActive,
      },
    });
  }

  async updateCourt(
    venueId: string,
    courtId: string,
    user: AuthUser,
    payload: unknown,
  ) {
    await this.requireOwnedVenue(venueId, user);
    const court = await this.prisma.court.findFirst({
      where: { id: courtId, venueId },
    });
    if (!court) {
      throw new NotFoundException('Court not found');
    }

    const input = assertObjectBody(payload);
    const data: Prisma.CourtUpdateInput = {};

    if (input.name !== undefined) {
      data.name = requireNonEmptyString(input, 'name', 1);
    }
    if (input.surfaceType !== undefined) {
      if (
        typeof input.surfaceType !== 'string' ||
        !Object.values(SurfaceType).includes(input.surfaceType as SurfaceType)
      ) {
        throw new BadRequestException('surfaceType must be INDOOR, OUTDOOR, or COVERED');
      }
      data.surfaceType = input.surfaceType as unknown as PrismaSurfaceType;
    }
    if (input.displayOrder !== undefined) {
      if (
        typeof input.displayOrder !== 'number' ||
        !Number.isInteger(input.displayOrder) ||
        input.displayOrder < 0
      ) {
        throw new BadRequestException('displayOrder must be a non-negative integer');
      }
      data.displayOrder = input.displayOrder;
    }
    if (input.isActive !== undefined) {
      if (typeof input.isActive !== 'boolean') {
        throw new BadRequestException('isActive must be a boolean');
      }
      data.isActive = input.isActive;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('At least one updatable field must be provided');
    }

    const updatedCourt = await this.prisma.court.update({
      where: { id: courtId },
      data,
    });

    const affectedActiveBookingsCount =
      input.isActive === false
        ? await this.prisma.booking.count({
            where: {
              courtId,
              status: {
                in: [PrismaBookingStatus.PENDING_PAYMENT, PrismaBookingStatus.CONFIRMED],
              },
              endTime: { gt: new Date() },
            },
          })
        : 0;

    return {
      court: updatedCourt,
      affectedActiveBookingsCount,
    };
  }

  async upsertPricingRules(venueId: string, user: AuthUser, payload: unknown) {
    const venue = await this.requireOwnedVenue(venueId, user);

    const parsed = upsertPricingScheduleSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const courtId = parsed.data.courtId ?? null;
    const dayType = parsed.data.dayType;
    const rules = parsed.data.rules;

    if (courtId !== null) {
      const court = await this.prisma.court.findFirst({
        where: { id: courtId, venueId },
        select: { id: true },
      });
      if (!court) {
        throw new NotFoundException('Court not found in this venue');
      }
    }

    validateScheduleCoverage(venue.openTime, venue.closeTime, rules, courtId === null);

    return this.prisma.$transaction(async (tx) => {
      await tx.pricingRule.deleteMany({
        where: {
          venueId,
          courtId,
          dayType: dayType as unknown as PrismaDayType,
        },
      });

      await tx.pricingRule.createMany({
        data: rules.map((rule) => ({
          venueId,
          courtId,
          dayType: dayType as unknown as PrismaDayType,
          startTime: rule.startTime,
          endTime: rule.endTime,
          pricePerHourVnd: rule.pricePerHourVnd,
        })),
      });

      return tx.pricingRule.findMany({
        where: {
          venueId,
          courtId,
          dayType: dayType as unknown as PrismaDayType,
        },
        orderBy: { startTime: 'asc' },
      });
    });
  }

  async listVenueBlocks(venueId: string, user: AuthUser) {
    await this.requireOwnedVenue(venueId, user);

    return this.prisma.courtBlock.findMany({
      where: {
        court: { venueId },
      },
      orderBy: { startTime: 'asc' },
      include: {
        court: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  async createCourtBlock(courtId: string, user: AuthUser, payload: unknown) {
    const court = await this.requireOwnedCourt(courtId, user);
    const input = assertObjectBody(payload);

    const reason = input.reason;
    if (
      typeof reason !== 'string' ||
      !Object.values(BlockReason).includes(reason as BlockReason)
    ) {
      throw new BadRequestException('reason must be MAINTENANCE, WALK_IN, or TOURNAMENT');
    }

    const note = optionalNullableString(input, 'note') ?? null;
    const startTime = parseIsoDateTime(input.startTime, 'startTime');
    const endTime = parseIsoDateTime(input.endTime, 'endTime');

    if (startTime.getTime() >= endTime.getTime()) {
      throw new BadRequestException('startTime must be strictly before endTime');
    }

    return this.prisma.$transaction(async (tx) => {
      const conflictingBookings = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM bookings
        WHERE court_id = ${court.id}::uuid
          AND status IN ('PENDING_PAYMENT'::"BookingStatus", 'CONFIRMED'::"BookingStatus")
          AND time_range && tstzrange(${startTime}::timestamptz, ${endTime}::timestamptz, '[)')
        LIMIT 1
      `;

      if (conflictingBookings.length > 0) {
        throw new ConflictException('COURT_BLOCK_CONFLICTS_WITH_BOOKING');
      }

      return tx.courtBlock.create({
        data: {
          courtId: court.id,
          createdBy: user.id,
          reason: reason as unknown as PrismaBlockReason,
          note,
          startTime,
          endTime,
        },
      });
    });
  }

  async deleteCourtBlock(courtId: string, blockId: string, user: AuthUser) {
    await this.requireOwnedCourt(courtId, user);

    const block = await this.prisma.courtBlock.findFirst({
      where: { id: blockId, courtId },
      select: { id: true },
    });

    if (!block) {
      throw new NotFoundException('Court block not found');
    }

    await this.prisma.courtBlock.delete({
      where: { id: blockId },
    });

    return { deleted: true, id: blockId };
  }

  async listAdminVenues(statusFilter?: string) {
    const where: Prisma.VenueWhereInput = {};

    if (statusFilter && statusFilter.trim().length > 0) {
      const normalized = statusFilter.trim().toUpperCase();
      if (!Object.values(VenueStatus).includes(normalized as VenueStatus)) {
        throw new BadRequestException('Invalid venue status filter');
      }
      where.status = normalized as PrismaVenueStatus;
    }

    const venues = await this.prisma.venue.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        owner: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
        courts: {
          select: {
            id: true,
            isActive: true,
          },
        },
        pricingRules: {
          select: {
            courtId: true,
            dayType: true,
            startTime: true,
            endTime: true,
            pricePerHourVnd: true,
          },
        },
      },
    });

    return venues.map((venue) => {
      const activeCourtsCount = venue.courts.filter((c) => c.isActive).length;
      const hasWeekdayPricingCoverage = hasFullDayCoverage(
        venue.openTime,
        venue.closeTime,
        venue.pricingRules,
        DayType.WEEKDAY,
      );
      const hasWeekendPricingCoverage = hasFullDayCoverage(
        venue.openTime,
        venue.closeTime,
        venue.pricingRules,
        DayType.WEEKEND,
      );

      const { pricingRules: _rules, courts: _courts, ...venueRest } = venue;
      return {
        ...venueRest,
        activeCourtsCount,
        hasWeekdayPricingCoverage,
        hasWeekendPricingCoverage,
      };
    });
  }

  async updateVenueStatus(venueId: string, payload: unknown) {
    const input = assertObjectBody(payload);
    const status = input.status;

    if (
      typeof status !== 'string' ||
      !Object.values(VenueStatus).includes(status as VenueStatus)
    ) {
      throw new BadRequestException(
        'status must be APPROVED, SUSPENDED, or PENDING_APPROVAL',
      );
    }

    const venue = await this.prisma.venue.findUnique({
      where: { id: venueId },
      include: {
        courts: {
          select: { id: true, isActive: true },
        },
        pricingRules: {
          select: {
            courtId: true,
            dayType: true,
            startTime: true,
            endTime: true,
            pricePerHourVnd: true,
          },
        },
      },
    });

    if (!venue) {
      throw new NotFoundException('Venue not found');
    }

    if (status === VenueStatus.APPROVED) {
      const missing: string[] = [];
      const activeCourtsCount = venue.courts.filter((c) => c.isActive).length;

      if (activeCourtsCount < 1) {
        missing.push('At least 1 active court is required before approval');
      }
      if (
        !hasFullDayCoverage(
          venue.openTime,
          venue.closeTime,
          venue.pricingRules,
          DayType.WEEKDAY,
        )
      ) {
        missing.push('100% WEEKDAY venue-default pricing coverage is required before approval');
      }
      if (
        !hasFullDayCoverage(
          venue.openTime,
          venue.closeTime,
          venue.pricingRules,
          DayType.WEEKEND,
        )
      ) {
        missing.push('100% WEEKEND venue-default pricing coverage is required before approval');
      }

      if (missing.length > 0) {
        throw new BadRequestException(missing);
      }
    }

    const updatedVenue = await this.prisma.venue.update({
      where: { id: venueId },
      data: {
        status: status as unknown as PrismaVenueStatus,
      },
    });

    const affectedActiveBookingsCount =
      status === VenueStatus.SUSPENDED
        ? await this.prisma.booking.count({
            where: {
              venueId,
              status: {
                in: [PrismaBookingStatus.PENDING_PAYMENT, PrismaBookingStatus.CONFIRMED],
              },
              endTime: { gt: new Date() },
            },
          })
        : 0;

    return {
      venue: updatedVenue,
      affectedActiveBookingsCount,
    };
  }

  private async requireOwnedVenue(venueId: string, user: AuthUser) {
    const venue = await this.prisma.venue.findUnique({
      where: { id: venueId },
    });

    if (!venue) {
      throw new NotFoundException('Venue not found');
    }

    if (user.role !== UserRole.ADMIN && venue.ownerId !== user.id) {
      throw new ForbiddenException('You do not own this venue');
    }

    return venue;
  }

  private async requireOwnedCourt(courtId: string, user: AuthUser) {
    const court = await this.prisma.court.findUnique({
      where: { id: courtId },
      include: {
        venue: {
          select: {
            id: true,
            ownerId: true,
          },
        },
      },
    });

    if (!court) {
      throw new NotFoundException('Court not found');
    }

    if (user.role !== UserRole.ADMIN && court.venue.ownerId !== user.id) {
      throw new ForbiddenException('You do not own this court');
    }

    return court;
  }

  private async generateUniqueSlug(baseSlug: string): Promise<string> {
    const existing = await this.prisma.venue.findUnique({
      where: { slug: baseSlug },
      select: { id: true },
    });
    if (!existing) {
      return baseSlug;
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = `${baseSlug}-${randomBytes(3).toString('hex')}`;
      const taken = await this.prisma.venue.findUnique({
        where: { slug: candidate },
        select: { id: true },
      });
      if (!taken) {
        return candidate;
      }
    }

    return `${baseSlug}-${Date.now()}`;
  }

  private async fetchActiveAutoCampaigns(venueIds: string[]) {
    if (venueIds.length === 0) {
      return [];
    }

    const now = new Date();
    const promotions = await this.prisma.promotion.findMany({
      where: {
        type: PrismaPromotionType.AUTO_CAMPAIGN,
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gte: now },
        OR: [{ venueId: null }, { venueId: { in: venueIds } }],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        venueId: true,
        name: true,
        description: true,
        discountType: true,
        discountValue: true,
        maxDiscountVnd: true,
        minBookingAmountVnd: true,
        maxUses: true,
        usedCount: true,
        startsAt: true,
        endsAt: true,
      },
    });

    return promotions
      .filter((promo) => promo.maxUses === null || promo.usedCount < promo.maxUses)
      .map(({ maxUses: _maxUses, usedCount: _usedCount, ...promo }) => promo);
  }
}
