import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus as PrismaBookingStatus,
  PromotionType as PrismaPromotionType,
  VenueStatus as PrismaVenueStatus,
} from '@prisma/client';
import { DayType, toVenueLocalParts } from '@pickleslot/shared';
import { PrismaService } from '../../common/prisma.service';
import { selectBestAutoCampaign } from '../promotions/discount-calculator';
import {
  calculateSlotPrice,
  parseTimeToMinutes,
  PricingRuleInput,
} from '../venues/pricing-calculator';

const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const THIRTY_MIN_MS = 30 * 60 * 1000;

export type AvailabilitySlotStatus =
  | 'AVAILABLE'
  | 'HELD'
  | 'BOOKED'
  | 'BLOCKED'
  | 'PAST';

export interface AvailabilitySlotCell {
  startTime: string;
  endTime: string;
  localStartTime: string;
  localEndTime: string;
  status: AvailabilitySlotStatus;
  originalPriceVnd: number;
  discountedPriceVnd: number;
  activeCampaignName: string | null;
}

export interface AvailabilityCourtGrid {
  id: string;
  name: string;
  surfaceType: string;
  displayOrder: number;
  slots: AvailabilitySlotCell[];
}

export interface VenueAvailabilityResponse {
  venue: {
    id: string;
    slug: string;
    name: string;
    openTime: string;
    closeTime: string;
    timezone: string;
    holdMinutes: number;
  };
  date: string;
  dayType: DayType;
  courts: AvailabilityCourtGrid[];
}

interface ActiveBookingRecord {
  id: string;
  courtId: string;
  startTime: Date;
  endTime: Date;
  status: PrismaBookingStatus;
  expiresAt: Date;
}

interface CourtBlockRecord {
  id: string;
  courtId: string;
  startTime: Date;
  endTime: Date;
}

function formatMinutesToHhmm(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function validateDateQuery(date?: string): string | undefined {
  if (date === undefined) {
    return undefined;
  }

  const trimmed = date.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const match = DATE_REGEX.exec(trimmed);
  if (!match) {
    throw new BadRequestException('Invalid date parameter; expected YYYY-MM-DD');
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
    throw new BadRequestException('Invalid calendar date; expected YYYY-MM-DD');
  }

  return trimmed;
}

function getTimezoneOffsetMs(utcMs: number, timezone: string): number {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(new Date(utcMs));
  const getPart = (type: Intl.DateTimeFormatPartTypes): number => {
    const found = parts.find((part) => part.type === type);
    return Number.parseInt(found?.value ?? '0', 10);
  };

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const rawHour = getPart('hour');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = getPart('minute');
  const second = getPart('second');

  const localAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  return localAsUtcMs - utcMs;
}

function zonedLocalToUtc(
  dateStr: string,
  minutesFromMidnight: number,
  timezone: string,
): Date {
  const [year, month, day] = dateStr
    .split('-')
    .map((segment) => Number.parseInt(segment, 10));
  const utcGuessMs = Date.UTC(year, month - 1, day, 0, minutesFromMidnight, 0, 0);
  const offset1 = getTimezoneOffsetMs(utcGuessMs, timezone);
  const candidate1 = utcGuessMs - offset1;
  const offset2 = getTimezoneOffsetMs(candidate1, timezone);
  return new Date(utcGuessMs - offset2);
}

@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async getVenueAvailability(
    slug: string,
    dateParam?: string,
  ): Promise<VenueAvailabilityResponse> {
    const validatedDate = validateDateQuery(dateParam);

    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      include: {
        courts: {
          where: { isActive: true },
          orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
        },
        pricingRules: true,
      },
    });

    if (!venue || venue.status !== PrismaVenueStatus.APPROVED) {
      throw new NotFoundException('Venue not found');
    }

    const now = new Date();
    const nowMs = now.getTime();
    const dateStr =
      validatedDate ?? toVenueLocalParts(now, venue.timezone).dateStr;

    const openMin = parseTimeToMinutes(venue.openTime);
    const closeMin = parseTimeToMinutes(venue.closeTime);
    const dayOpenUtc = zonedLocalToUtc(dateStr, openMin, venue.timezone);
    const dayCloseUtc = zonedLocalToUtc(dateStr, closeMin, venue.timezone);
    const dayType = toVenueLocalParts(dayOpenUtc, venue.timezone).dayType;

    const courtIds = venue.courts.map((court) => court.id);

    const [activeBookings, overlappingBlocks, autoCampaigns] = await Promise.all([
      courtIds.length > 0
        ? this.prisma.booking.findMany({
            where: {
              venueId: venue.id,
              courtId: { in: courtIds },
              status: {
                in: [
                  PrismaBookingStatus.PENDING_PAYMENT,
                  PrismaBookingStatus.CONFIRMED,
                ],
              },
              startTime: { lt: dayCloseUtc },
              endTime: { gt: dayOpenUtc },
            },
            select: {
              id: true,
              courtId: true,
              startTime: true,
              endTime: true,
              status: true,
              expiresAt: true,
            },
          })
        : Promise.resolve<ActiveBookingRecord[]>([]),
      courtIds.length > 0
        ? this.prisma.courtBlock.findMany({
            where: {
              courtId: { in: courtIds },
              startTime: { lt: dayCloseUtc },
              endTime: { gt: dayOpenUtc },
            },
            select: {
              id: true,
              courtId: true,
              startTime: true,
              endTime: true,
            },
          })
        : Promise.resolve<CourtBlockRecord[]>([]),
      this.prisma.promotion.findMany({
        where: {
          type: PrismaPromotionType.AUTO_CAMPAIGN,
          isActive: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
          OR: [{ venueId: null }, { venueId: venue.id }],
        },
      }),
    ]);

    const eligibleCampaigns = autoCampaigns.filter(
      (promo) => promo.maxUses === null || promo.usedCount < promo.maxUses,
    );

    const bookingsByCourt = new Map<string, ActiveBookingRecord[]>();
    for (const booking of activeBookings) {
      const list = bookingsByCourt.get(booking.courtId);
      if (list) {
        list.push(booking);
      } else {
        bookingsByCourt.set(booking.courtId, [booking]);
      }
    }

    const blocksByCourt = new Map<string, CourtBlockRecord[]>();
    for (const block of overlappingBlocks) {
      const list = blocksByCourt.get(block.courtId);
      if (list) {
        list.push(block);
      } else {
        blocksByCourt.set(block.courtId, [block]);
      }
    }

    const pricingRules: PricingRuleInput[] = venue.pricingRules.map((rule) => ({
      courtId: rule.courtId,
      dayType: rule.dayType as unknown as DayType,
      startTime: rule.startTime,
      endTime: rule.endTime,
      pricePerHourVnd: rule.pricePerHourVnd,
    }));

    const timeSlots: Array<{
      startTime: Date;
      endTime: Date;
      localStartTime: string;
      localEndTime: string;
    }> = [];

    for (let minute = openMin; minute < closeMin; minute += 30) {
      const cellStart = zonedLocalToUtc(dateStr, minute, venue.timezone);
      const cellEnd = new Date(cellStart.getTime() + THIRTY_MIN_MS);
      timeSlots.push({
        startTime: cellStart,
        endTime: cellEnd,
        localStartTime: formatMinutesToHhmm(minute),
        localEndTime: formatMinutesToHhmm(minute + 30),
      });
    }

    const courts: AvailabilityCourtGrid[] = venue.courts.map((court) => {
      const courtBookings = bookingsByCourt.get(court.id) ?? [];
      const courtBlocks = blocksByCourt.get(court.id) ?? [];

      const slots: AvailabilitySlotCell[] = timeSlots.map((slot) => {
        const cellStartMs = slot.startTime.getTime();
        const cellEndMs = slot.endTime.getTime();

        let status: AvailabilitySlotStatus = 'AVAILABLE';
        if (cellStartMs <= nowMs) {
          status = 'PAST';
        } else if (
          courtBookings.some(
            (booking) =>
              booking.status === PrismaBookingStatus.CONFIRMED &&
              booking.startTime.getTime() < cellEndMs &&
              booking.endTime.getTime() > cellStartMs,
          )
        ) {
          status = 'BOOKED';
        } else if (
          courtBookings.some(
            (booking) =>
              booking.status === PrismaBookingStatus.PENDING_PAYMENT &&
              booking.expiresAt.getTime() > nowMs &&
              booking.startTime.getTime() < cellEndMs &&
              booking.endTime.getTime() > cellStartMs,
          )
        ) {
          status = 'HELD';
        } else if (
          courtBlocks.some(
            (block) =>
              block.startTime.getTime() < cellEndMs &&
              block.endTime.getTime() > cellStartMs,
          )
        ) {
          status = 'BLOCKED';
        }

        const slotPrice = calculateSlotPrice({
          startTime: slot.startTime,
          endTime: slot.endTime,
          timezone: venue.timezone,
          courtId: court.id,
          rules: pricingRules,
        });

        const originalPriceVnd = slotPrice.subtotalVnd;
        const pricePerHourVnd =
          slotPrice.breakdown[0]?.pricePerHourVnd ?? originalPriceVnd * 2;
        const bestCampaign = selectBestAutoCampaign(
          pricePerHourVnd,
          eligibleCampaigns,
        );
        const bucketDiscountVnd = bestCampaign
          ? Math.floor(bestCampaign.discountAmountVnd / 2)
          : 0;
        const discountedPriceVnd = Math.max(
          0,
          originalPriceVnd - bucketDiscountVnd,
        );
        const activeCampaignName =
          bestCampaign && bucketDiscountVnd > 0
            ? bestCampaign.campaign.name
            : null;

        return {
          startTime: slot.startTime.toISOString(),
          endTime: slot.endTime.toISOString(),
          localStartTime: slot.localStartTime,
          localEndTime: slot.localEndTime,
          status,
          originalPriceVnd,
          discountedPriceVnd,
          activeCampaignName,
        };
      });

      return {
        id: court.id,
        name: court.name,
        surfaceType: court.surfaceType,
        displayOrder: court.displayOrder,
        slots,
      };
    });

    return {
      venue: {
        id: venue.id,
        slug: venue.slug,
        name: venue.name,
        openTime: venue.openTime,
        closeTime: venue.closeTime,
        timezone: venue.timezone,
        holdMinutes: venue.holdMinutes,
      },
      date: dateStr,
      dayType,
      courts,
    };
  }
}
