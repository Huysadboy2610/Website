import { DayType } from './enums';

const THIRTY_MIN_MS = 30 * 60 * 1000;
const MIN_DURATION_MINUTES = 60;
const MAX_DURATION_MINUTES = 240;

export interface VenueLocalParts {
  dateStr: string;
  minutesFromMidnight: number;
  dayType: DayType;
}

/**
 * Splits an ISO time range into sorted 30-minute bucket start timestamps (epoch seconds).
 */
export function splitIntoThirtyMinBuckets(startIso: string, endIso: string): number[] {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new RangeError('Invalid ISO date string');
  }

  if (startMs >= endMs) {
    throw new RangeError('startIso must be strictly before endIso');
  }

  if (startMs % THIRTY_MIN_MS !== 0 || endMs % THIRTY_MIN_MS !== 0) {
    throw new RangeError('Start and end times must align to exact 30-minute boundaries');
  }

  const durationMinutes = (endMs - startMs) / 60_000;
  if (durationMinutes < MIN_DURATION_MINUTES || durationMinutes > MAX_DURATION_MINUTES) {
    throw new RangeError('Booking duration must be between 60 and 240 minutes');
  }

  const buckets: number[] = [];
  for (let currentMs = startMs; currentMs < endMs; currentMs += THIRTY_MIN_MS) {
    buckets.push(currentMs / 1000);
  }

  return buckets;
}

/**
 * Extracts local calendar date, minutes from midnight (0..1439), and weekday/weekend
 * classification in the venue's IANA timezone.
 */
export function toVenueLocalParts(date: Date, timezone: string): VenueLocalParts {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new RangeError('Invalid Date');
  }

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const getPart = (type: Intl.DateTimeFormatPartTypes): string => {
    const found = parts.find((part) => part.type === type);
    if (!found) {
      throw new Error(`Missing Intl date part "${type}" for timezone "${timezone}"`);
    }
    return found.value;
  };

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const rawHour = Number.parseInt(getPart('hour'), 10);
  const minute = Number.parseInt(getPart('minute'), 10);
  const weekday = getPart('weekday');

  // Guard against Node/ICU implementations returning 24 for midnight.
  const hour = rawHour === 24 ? 0 : rawHour;
  const minutesFromMidnight = hour * 60 + minute;
  const dayType =
    weekday.startsWith('Sat') || weekday.startsWith('Sun')
      ? DayType.WEEKEND
      : DayType.WEEKDAY;

  return {
    dateStr: `${year}-${month}-${day}`,
    minutesFromMidnight,
    dayType,
  };
}

/**
 * Formats an integer VND amount with Vietnamese dot grouping and currency symbol.
 */
export function formatVnd(amount: number): string {
  if (!Number.isFinite(amount)) {
    throw new RangeError('Amount must be a finite number');
  }

  const formatted = new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: 0,
  }).format(Math.trunc(amount));

  return `${formatted} ₫`;
}
