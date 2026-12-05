import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus as PrismaBookingStatus,
  PaymentStatus as PrismaPaymentStatus,
  Prisma,
  VenueStatus as PrismaVenueStatus,
} from '@prisma/client';
import { toVenueLocalParts, UserRole } from '@pickleslot/shared';
import { PrismaService } from '../../common/prisma.service';
import type { AuthUser } from '../auth/types/auth-user.type';
import { parseTimeToMinutes } from '../venues/pricing-calculator';

const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ANALYTICS_RANGE_DAYS = 366;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AnalyticsDateQuery {
  from?: string;
  to?: string;
}

export interface OwnerAnalyticsQuery extends AnalyticsDateQuery {
  venueId?: string;
}

export interface DailyRevenuePoint {
  date: string;
  revenueVnd: number;
  bookingsCount: number;
}

export interface OwnerAnalyticsResponse {
  from: string;
  to: string;
  venueId: string | null;
  totalRevenueVnd: number;
  totalDiscountVnd: number;
  confirmedCount: number;
  cancelledCount: number;
  expiredCount: number;
  pendingCount: number;
  utilizationPercent: number;
  dailyRevenue: DailyRevenuePoint[];
}

export interface TopVenueAnalyticsItem {
  venueId: string;
  name: string;
  slug: string;
  revenueVnd: number;
  confirmedCount: number;
}

export interface AdminAnalyticsResponse {
  from: string;
  to: string;
  platformGmvVnd: number;
  platformDiscountVnd: number;
  totalVenues: number;
  approvedVenuesCount: number;
  pendingVenuesCount: number;
  suspendedVenuesCount: number;
  totalUsers: number;
  unresolvedLatePaymentsCount: number;
  topVenues: TopVenueAnalyticsItem[];
}

interface ResolvedDateRange {
  from: string;
  to: string;
  rangeStartUtc: Date;
  rangeEndExclusiveUtc: Date;
  dates: string[];
}

function assertValidUuid(value: string, field: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new BadRequestException(`${field} must be a valid UUID`);
  }
  return trimmed;
}

function validateCalendarDate(value: string, field: string): string {
  const trimmed = value.trim();
  const match = DATE_REGEX.exec(trimmed);
  if (!match) {
    throw new BadRequestException(
      `Invalid ${field} date format "${value}"; expected YYYY-MM-DD`,
    );
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const utc = new Date(Date.UTC(year, month - 1, day));

  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new BadRequestException(
      `Invalid ${field} calendar date "${value}"; expected YYYY-MM-DD`,
    );
  }

  return trimmed;
}

function parseDateToUtcMidnightMs(dateStr: string): number {
  const [year, month, day] = dateStr
    .split('-')
    .map((segment) => Number.parseInt(segment, 10));
  return Date.UTC(year, month - 1, day);
}

function resolveDateRange(query: AnalyticsDateQuery): ResolvedDateRange {
  const now = new Date();
  const defaultTo = toVenueLocalParts(now, DEFAULT_TIMEZONE).dateStr;
  const defaultFrom = toVenueLocalParts(
    new Date(now.getTime() - 30 * DAY_MS),
    DEFAULT_TIMEZONE,
  ).dateStr;

  const from =
    query.from !== undefined
      ? validateCalendarDate(query.from, 'from')
      : defaultFrom;
  const to =
    query.to !== undefined ? validateCalendarDate(query.to, 'to') : defaultTo;

  const fromUtcMs = parseDateToUtcMidnightMs(from);
  const toUtcMs = parseDateToUtcMidnightMs(to);

  if (fromUtcMs > toUtcMs) {
    throw new BadRequestException('from date must be less than or equal to to date');
  }

  const inclusiveDays = Math.round((toUtcMs - fromUtcMs) / DAY_MS) + 1;
  if (inclusiveDays > MAX_ANALYTICS_RANGE_DAYS) {
    throw new BadRequestException('DATE_RANGE_TOO_LARGE');
  }

  const dates: string[] = [];
  for (let ms = fromUtcMs; ms <= toUtcMs; ms += DAY_MS) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }

  const rangeStartUtc = new Date(`${from}T00:00:00.000+07:00`);
  const nextDayAfterTo = new Date(toUtcMs + DAY_MS).toISOString().slice(0, 10);
  const rangeEndExclusiveUtc = new Date(`${nextDayAfterTo}T00:00:00.000+07:00`);

  return {
    from,
    to,
    rangeStartUtc,
    rangeEndExclusiveUtc,
    dates,
  };
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOwnerAnalytics(
    actor: AuthUser,
    query: OwnerAnalyticsQuery,
  ): Promise<OwnerAnalyticsResponse> {
    const range = resolveDateRange(query);

    let normalizedVenueId: string | null = null;
    if (query.venueId !== undefined && query.venueId.trim().length > 0) {
      normalizedVenueId = assertValidUuid(query.venueId, 'venueId');
    }

    const venues = await this.resolveTargetVenues(actor, normalizedVenueId);

    const dailyMap = new Map<string, DailyRevenuePoint>();
    for (const date of range.dates) {
      dailyMap.set(date, { date, revenueVnd: 0, bookingsCount: 0 });
    }

    if (venues.length === 0) {
      return {
        from: range.from,
        to: range.to,
        venueId: normalizedVenueId,
        totalRevenueVnd: 0,
        totalDiscountVnd: 0,
        confirmedCount: 0,
        cancelledCount: 0,
        expiredCount: 0,
        pendingCount: 0,
        utilizationPercent: 0,
        dailyRevenue: Array.from(dailyMap.values()),
      };
    }

    const totalDays = range.dates.length;
    const venueTimezoneById = new Map<string, string>();
    let totalActiveCourtOperatingMinutes = 0;

    for (const venue of venues) {
      venueTimezoneById.set(venue.id, venue.timezone);
      const dailyOperatingMinutes =
        parseTimeToMinutes(venue.closeTime) - parseTimeToMinutes(venue.openTime);
      totalActiveCourtOperatingMinutes +=
        dailyOperatingMinutes * venue.courts.length * totalDays;
    }

    const bookings = await this.prisma.booking.findMany({
      where: {
        venueId: { in: venues.map((venue) => venue.id) },
        startTime: {
          gte: range.rangeStartUtc,
          lt: range.rangeEndExclusiveUtc,
        },
      },
      select: {
        venueId: true,
        status: true,
        totalPriceVnd: true,
        discountAmountVnd: true,
        startTime: true,
        endTime: true,
      },
    });

    let totalRevenueVnd = 0;
    let totalDiscountVnd = 0;
    let confirmedCount = 0;
    let cancelledCount = 0;
    let expiredCount = 0;
    let pendingCount = 0;
    let confirmedBookedMinutes = 0;

    for (const booking of bookings) {
      switch (booking.status) {
        case PrismaBookingStatus.CONFIRMED: {
          confirmedCount += 1;
          totalRevenueVnd += booking.totalPriceVnd;
          totalDiscountVnd += booking.discountAmountVnd;
          confirmedBookedMinutes +=
            (booking.endTime.getTime() - booking.startTime.getTime()) / 60_000;

          const timezone = venueTimezoneById.get(booking.venueId) ?? DEFAULT_TIMEZONE;
          const localDate = toVenueLocalParts(booking.startTime, timezone).dateStr;
          const dayBucket = dailyMap.get(localDate);
          if (dayBucket) {
            dayBucket.revenueVnd += booking.totalPriceVnd;
            dayBucket.bookingsCount += 1;
          }
          break;
        }
        case PrismaBookingStatus.CANCELLED:
          cancelledCount += 1;
          break;
        case PrismaBookingStatus.EXPIRED:
          expiredCount += 1;
          break;
        case PrismaBookingStatus.PENDING_PAYMENT:
          pendingCount += 1;
          break;
      }
    }

    const utilizationPercent =
      totalActiveCourtOperatingMinutes === 0
        ? 0
        : Math.min(
            100,
            Math.max(
              0,
              Math.round(
                (confirmedBookedMinutes / totalActiveCourtOperatingMinutes) * 10000,
              ) / 100,
            ),
          );

    return {
      from: range.from,
      to: range.to,
      venueId: normalizedVenueId,
      totalRevenueVnd,
      totalDiscountVnd,
      confirmedCount,
      cancelledCount,
      expiredCount,
      pendingCount,
      utilizationPercent,
      dailyRevenue: Array.from(dailyMap.values()),
    };
  }

  async getAdminAnalytics(
    query: AnalyticsDateQuery,
  ): Promise<AdminAnalyticsResponse> {
    const range = resolveDateRange(query);
    const confirmedRangeWhere: Prisma.BookingWhereInput = {
      status: PrismaBookingStatus.CONFIRMED,
      startTime: {
        gte: range.rangeStartUtc,
        lt: range.rangeEndExclusiveUtc,
      },
    };

    const [
      gmvAggregate,
      venueStatusGroups,
      totalUsers,
      unresolvedLatePaymentsCount,
      topVenueGroups,
    ] = await Promise.all([
      this.prisma.booking.aggregate({
        where: confirmedRangeWhere,
        _sum: {
          totalPriceVnd: true,
          discountAmountVnd: true,
        },
      }),
      this.prisma.venue.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.user.count(),
      this.prisma.paymentTransaction.count({
        where: { status: PrismaPaymentStatus.LATE_PAYMENT_NEEDS_REFUND },
      }),
      this.prisma.booking.groupBy({
        by: ['venueId'],
        where: confirmedRangeWhere,
        _sum: { totalPriceVnd: true },
        _count: { _all: true },
        orderBy: { _sum: { totalPriceVnd: 'desc' } },
        take: 5,
      }),
    ]);

    let approvedVenuesCount = 0;
    let pendingVenuesCount = 0;
    let suspendedVenuesCount = 0;

    for (const group of venueStatusGroups) {
      switch (group.status) {
        case PrismaVenueStatus.APPROVED:
          approvedVenuesCount = group._count._all;
          break;
        case PrismaVenueStatus.PENDING_APPROVAL:
          pendingVenuesCount = group._count._all;
          break;
        case PrismaVenueStatus.SUSPENDED:
          suspendedVenuesCount = group._count._all;
          break;
      }
    }

    const totalVenues =
      approvedVenuesCount + pendingVenuesCount + suspendedVenuesCount;

    const topVenueIds = topVenueGroups.map((group) => group.venueId);
    const venueDetails =
      topVenueIds.length > 0
        ? await this.prisma.venue.findMany({
            where: { id: { in: topVenueIds } },
            select: { id: true, name: true, slug: true },
          })
        : [];
    const venueById = new Map(venueDetails.map((venue) => [venue.id, venue]));

    const topVenues: TopVenueAnalyticsItem[] = topVenueGroups.map((group) => {
      const venue = venueById.get(group.venueId);
      return {
        venueId: group.venueId,
        name: venue?.name ?? '',
        slug: venue?.slug ?? '',
        revenueVnd: group._sum.totalPriceVnd ?? 0,
        confirmedCount: group._count._all,
      };
    });

    return {
      from: range.from,
      to: range.to,
      platformGmvVnd: gmvAggregate._sum.totalPriceVnd ?? 0,
      platformDiscountVnd: gmvAggregate._sum.discountAmountVnd ?? 0,
      totalVenues,
      approvedVenuesCount,
      pendingVenuesCount,
      suspendedVenuesCount,
      totalUsers,
      unresolvedLatePaymentsCount,
      topVenues,
    };
  }

  private async resolveTargetVenues(
    actor: AuthUser,
    venueId: string | null,
  ) {
    if (venueId !== null) {
      const venue = await this.prisma.venue.findUnique({
        where: { id: venueId },
        select: {
          id: true,
          ownerId: true,
          openTime: true,
          closeTime: true,
          timezone: true,
          courts: {
            where: { isActive: true },
            select: { id: true },
          },
        },
      });

      if (!venue) {
        throw new NotFoundException('Venue not found');
      }

      if (actor.role !== UserRole.ADMIN && venue.ownerId !== actor.id) {
        throw new ForbiddenException('You do not own this venue');
      }

      return [venue];
    }

    const where: Prisma.VenueWhereInput =
      actor.role === UserRole.ADMIN ? {} : { ownerId: actor.id };

    return this.prisma.venue.findMany({
      where,
      select: {
        id: true,
        ownerId: true,
        openTime: true,
        closeTime: true,
        timezone: true,
        courts: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });
  }
}
