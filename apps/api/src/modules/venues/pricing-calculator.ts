import { BadRequestException } from '@nestjs/common';
import { DayType, toVenueLocalParts } from '@pickleslot/shared';

const THIRTY_MIN_MS = 30 * 60 * 1000;
const HH_MM_REGEX = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

export interface ScheduleRuleInput {
  startTime: string;
  endTime: string;
  pricePerHourVnd: number;
}

export interface PricingRuleInput extends ScheduleRuleInput {
  courtId: string | null;
  dayType: DayType;
}

export interface PriceBreakdownSegment {
  startTime: string;
  endTime: string;
  dayType: DayType;
  pricePerHourVnd: number;
  amountVnd: number;
}

export interface CalculateSlotPriceInput {
  startTime: Date;
  endTime: Date;
  timezone: string;
  courtId: string;
  rules: PricingRuleInput[];
}

export interface SlotPriceResult {
  subtotalVnd: number;
  breakdown: PriceBreakdownSegment[];
}

interface NormalizedRule {
  startMin: number;
  endMin: number;
  pricePerHourVnd: number;
}

function formatMinutesToHhmm(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  if (typeof hhmm !== 'string' || !HH_MM_REGEX.test(hhmm)) {
    throw new BadRequestException(`Invalid time format "${String(hhmm)}"; expected HH:MM or 24:00`);
  }

  const [hourStr, minuteStr] = hhmm.split(':');
  const hours = Number.parseInt(hourStr, 10);
  const minutes = Number.parseInt(minuteStr, 10);
  const totalMinutes = hours * 60 + minutes;

  if (totalMinutes < 0 || totalMinutes > 1440 || totalMinutes % 30 !== 0) {
    throw new BadRequestException(`Time "${hhmm}" must align to 30-minute boundaries between 00:00 and 24:00`);
  }

  return totalMinutes;
}

export function validateScheduleCoverage(
  openTime: string,
  closeTime: string,
  rules: ScheduleRuleInput[],
  requireFullCoverage: boolean,
): void {
  const openMin = parseTimeToMinutes(openTime);
  const closeMin = parseTimeToMinutes(closeTime);

  if (openMin >= closeMin) {
    throw new BadRequestException('Venue openTime must be strictly before closeTime');
  }

  if (!Array.isArray(rules)) {
    throw new BadRequestException('rules must be an array');
  }

  const normalized: NormalizedRule[] = rules.map((rule) => {
    const startMin = parseTimeToMinutes(rule.startTime);
    const endMin = parseTimeToMinutes(rule.endTime);

    if (startMin >= endMin) {
      throw new BadRequestException(
        `Pricing rule startTime (${rule.startTime}) must be strictly before endTime (${rule.endTime})`,
      );
    }

    if (startMin < openMin || endMin > closeMin) {
      throw new BadRequestException(
        `Pricing rule ${rule.startTime}-${rule.endTime} falls outside venue operating hours (${openTime}-${closeTime})`,
      );
    }

    if (!Number.isInteger(rule.pricePerHourVnd) || rule.pricePerHourVnd <= 0) {
      throw new BadRequestException('pricePerHourVnd must be a positive integer');
    }

    return {
      startMin,
      endMin,
      pricePerHourVnd: rule.pricePerHourVnd,
    };
  });

  normalized.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i].startMin < normalized[i - 1].endMin) {
      throw new BadRequestException('Pricing rules must not overlap');
    }
  }

  if (!requireFullCoverage) {
    return;
  }

  let cursor = openMin;
  for (const rule of normalized) {
    if (rule.startMin !== cursor) {
      throw new BadRequestException(
        `Pricing schedule must cover 100% of operating hours (${openTime}-${closeTime}) without gaps`,
      );
    }
    cursor = rule.endMin;
  }

  if (cursor !== closeMin) {
    throw new BadRequestException(
      `Pricing schedule must cover 100% of operating hours (${openTime}-${closeTime}) without gaps`,
    );
  }
}

export function calculateSlotPrice(input: CalculateSlotPriceInput): SlotPriceResult {
  if (!(input.startTime instanceof Date) || Number.isNaN(input.startTime.getTime())) {
    throw new BadRequestException('Invalid startTime');
  }
  if (!(input.endTime instanceof Date) || Number.isNaN(input.endTime.getTime())) {
    throw new BadRequestException('Invalid endTime');
  }

  const startMs = input.startTime.getTime();
  const endMs = input.endTime.getTime();

  if (startMs >= endMs) {
    throw new BadRequestException('startTime must be strictly before endTime');
  }
  if (startMs % THIRTY_MIN_MS !== 0 || endMs % THIRTY_MIN_MS !== 0) {
    throw new BadRequestException('startTime and endTime must align to 30-minute boundaries');
  }

  const parsedRules = input.rules.map((rule) => ({
    courtId: rule.courtId,
    dayType: rule.dayType,
    startMin: parseTimeToMinutes(rule.startTime),
    endMin: parseTimeToMinutes(rule.endTime),
    pricePerHourVnd: rule.pricePerHourVnd,
  }));

  const breakdown: PriceBreakdownSegment[] = [];
  let subtotalVnd = 0;

  for (let bucketMs = startMs; bucketMs < endMs; bucketMs += THIRTY_MIN_MS) {
    const local = toVenueLocalParts(new Date(bucketMs), input.timezone);
    const minute = local.minutesFromMidnight;

    const matchingRule =
      parsedRules.find(
        (rule) =>
          rule.courtId === input.courtId &&
          rule.dayType === local.dayType &&
          rule.startMin <= minute &&
          minute < rule.endMin,
      ) ??
      parsedRules.find(
        (rule) =>
          rule.courtId === null &&
          rule.dayType === local.dayType &&
          rule.startMin <= minute &&
          minute < rule.endMin,
      );

    if (!matchingRule) {
      throw new BadRequestException('PRICING_RULE_MISSING');
    }

    const bucketAmountVnd = Math.round(matchingRule.pricePerHourVnd / 2);
    const bucketStartHhmm = formatMinutesToHhmm(minute);
    const bucketEndHhmm = formatMinutesToHhmm(minute + 30);

    const lastSegment = breakdown[breakdown.length - 1];
    if (
      lastSegment &&
      lastSegment.dayType === local.dayType &&
      lastSegment.pricePerHourVnd === matchingRule.pricePerHourVnd &&
      lastSegment.endTime === bucketStartHhmm
    ) {
      lastSegment.endTime = bucketEndHhmm;
      lastSegment.amountVnd += bucketAmountVnd;
    } else {
      breakdown.push({
        startTime: bucketStartHhmm,
        endTime: bucketEndHhmm,
        dayType: local.dayType,
        pricePerHourVnd: matchingRule.pricePerHourVnd,
        amountVnd: bucketAmountVnd,
      });
    }

    subtotalVnd += bucketAmountVnd;
  }

  return { subtotalVnd, breakdown };
}
