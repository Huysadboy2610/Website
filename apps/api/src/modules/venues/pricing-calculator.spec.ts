import { BadRequestException } from '@nestjs/common';
import { DayType } from '@pickleslot/shared';
import {
  calculateSlotPrice,
  parseTimeToMinutes,
  validateScheduleCoverage,
} from './pricing-calculator';

describe('PricingCalculator', () => {
  describe('parseTimeToMinutes', () => {
    it('parses valid 30-minute aligned HH:MM times including 24:00', () => {
      expect(parseTimeToMinutes('00:00')).toBe(0);
      expect(parseTimeToMinutes('06:00')).toBe(360);
      expect(parseTimeToMinutes('17:30')).toBe(1050);
      expect(parseTimeToMinutes('24:00')).toBe(1440);
    });

    it('rejects invalid formats, out-of-range times, and non-30-minute aligned times', () => {
      for (const bad of ['6:00', '06:15', '17:45', '24:30', '25:00', 'invalid']) {
        expect(() => parseTimeToMinutes(bad)).toThrow(BadRequestException);
      }
    });
  });

  describe('validateScheduleCoverage', () => {
    it('accepts full 100% coverage across [openTime, closeTime) even when rules are unsorted', () => {
      expect(() =>
        validateScheduleCoverage(
          '06:00',
          '22:00',
          [
            { startTime: '17:00', endTime: '22:00', pricePerHourVnd: 240000 },
            { startTime: '06:00', endTime: '17:00', pricePerHourVnd: 160000 },
          ],
          true,
        ),
      ).not.toThrow();
    });

    it('rejects overlapping rules', () => {
      expect(() =>
        validateScheduleCoverage(
          '06:00',
          '22:00',
          [
            { startTime: '06:00', endTime: '17:30', pricePerHourVnd: 160000 },
            { startTime: '17:00', endTime: '22:00', pricePerHourVnd: 240000 },
          ],
          true,
        ),
      ).toThrow(BadRequestException);
    });

    it('rejects uncovered gaps when requireFullCoverage is true (06:00-17:00 + 18:00-22:00 for 06:00-22:00)', () => {
      expect(() =>
        validateScheduleCoverage(
          '06:00',
          '22:00',
          [
            { startTime: '06:00', endTime: '17:00', pricePerHourVnd: 160000 },
            { startTime: '18:00', endTime: '22:00', pricePerHourVnd: 240000 },
          ],
          true,
        ),
      ).toThrow(BadRequestException);
    });

    it('allows partial schedules when requireFullCoverage is false, while still rejecting overlaps and out-of-hours rules', () => {
      expect(() =>
        validateScheduleCoverage(
          '06:00',
          '22:00',
          [{ startTime: '17:00', endTime: '20:00', pricePerHourVnd: 300000 }],
          false,
        ),
      ).not.toThrow();

      expect(() =>
        validateScheduleCoverage(
          '06:00',
          '22:00',
          [{ startTime: '05:30', endTime: '08:00', pricePerHourVnd: 300000 }],
          false,
        ),
      ).toThrow(BadRequestException);

      expect(() =>
        validateScheduleCoverage(
          '06:00',
          '22:00',
          [
            { startTime: '17:00', endTime: '19:00', pricePerHourVnd: 300000 },
            { startTime: '18:30', endTime: '20:00', pricePerHourVnd: 320000 },
          ],
          false,
        ),
      ).toThrow(BadRequestException);
    });
  });

  describe('calculateSlotPrice', () => {
    const courtId = '11111111-1111-4111-8111-111111111111';
    const baseRules = [
      {
        courtId: null,
        dayType: DayType.WEEKDAY,
        startTime: '06:00',
        endTime: '17:00',
        pricePerHourVnd: 160000,
      },
      {
        courtId: null,
        dayType: DayType.WEEKDAY,
        startTime: '17:00',
        endTime: '22:00',
        pricePerHourVnd: 240000,
      },
      {
        courtId: null,
        dayType: DayType.WEEKEND,
        startTime: '00:00',
        endTime: '17:00',
        pricePerHourVnd: 200000,
      },
      {
        courtId: null,
        dayType: DayType.WEEKEND,
        startTime: '17:00',
        endTime: '22:00',
        pricePerHourVnd: 280000,
      },
    ];

    it('splits peak/off-peak across 16:30-18:00 (30m off-peak + 60m peak)', () => {
      // 2026-12-03 is Thursday (WEEKDAY) in Asia/Ho_Chi_Minh
      const result = calculateSlotPrice({
        startTime: new Date('2026-12-03T16:30:00+07:00'),
        endTime: new Date('2026-12-03T18:00:00+07:00'),
        timezone: 'Asia/Ho_Chi_Minh',
        courtId,
        rules: baseRules,
      });

      expect(result.subtotalVnd).toBe(320000);
      expect(result.breakdown).toEqual([
        {
          startTime: '16:30',
          endTime: '17:00',
          dayType: DayType.WEEKDAY,
          pricePerHourVnd: 160000,
          amountVnd: 80000,
        },
        {
          startTime: '17:00',
          endTime: '18:00',
          dayType: DayType.WEEKDAY,
          pricePerHourVnd: 240000,
          amountVnd: 240000,
        },
      ]);
    });

    it('applies court-specific override only for its matching 30-min buckets and falls back to venue defaults', () => {
      const result = calculateSlotPrice({
        startTime: new Date('2026-12-03T17:00:00+07:00'),
        endTime: new Date('2026-12-03T19:30:00+07:00'),
        timezone: 'Asia/Ho_Chi_Minh',
        courtId,
        rules: [
          ...baseRules,
          {
            courtId,
            dayType: DayType.WEEKDAY,
            startTime: '17:30',
            endTime: '19:00',
            pricePerHourVnd: 300000,
          },
        ],
      });

      // 17:00-17:30 -> 120,000 | 17:30-19:00 -> 3 * 150,000 = 450,000 | 19:00-19:30 -> 120,000
      expect(result.subtotalVnd).toBe(690000);
      expect(result.breakdown).toEqual([
        {
          startTime: '17:00',
          endTime: '17:30',
          dayType: DayType.WEEKDAY,
          pricePerHourVnd: 240000,
          amountVnd: 120000,
        },
        {
          startTime: '17:30',
          endTime: '19:00',
          dayType: DayType.WEEKDAY,
          pricePerHourVnd: 300000,
          amountVnd: 450000,
        },
        {
          startTime: '19:00',
          endTime: '19:30',
          dayType: DayType.WEEKDAY,
          pricePerHourVnd: 240000,
          amountVnd: 120000,
        },
      ]);
    });

    it('[Review Focus #1] classifies 2026-12-05T00:30:00+07:00 to 01:30:00+07:00 (Friday UTC) strictly as WEEKEND in Asia/Ho_Chi_Minh', () => {
      // In UTC this is Friday 2026-12-04T17:30:00Z .. 18:30:00Z,
      // but in Asia/Ho_Chi_Minh it is Saturday 2026-12-05 00:30 .. 01:30 (WEEKEND).
      const result = calculateSlotPrice({
        startTime: new Date('2026-12-05T00:30:00+07:00'),
        endTime: new Date('2026-12-05T01:30:00+07:00'),
        timezone: 'Asia/Ho_Chi_Minh',
        courtId,
        rules: [
          {
            courtId: null,
            dayType: DayType.WEEKDAY,
            startTime: '00:00',
            endTime: '24:00',
            pricePerHourVnd: 100000,
          },
          {
            courtId: null,
            dayType: DayType.WEEKEND,
            startTime: '00:00',
            endTime: '24:00',
            pricePerHourVnd: 220000,
          },
        ],
      });

      expect(result.subtotalVnd).toBe(220000);
      expect(result.breakdown).toEqual([
        {
          startTime: '00:30',
          endTime: '01:30',
          dayType: DayType.WEEKEND,
          pricePerHourVnd: 220000,
          amountVnd: 220000,
        },
      ]);
    });

    it('throws BadRequestException with PRICING_RULE_MISSING when no rule covers a bucket', () => {
      expect(() =>
        calculateSlotPrice({
          startTime: new Date('2026-12-03T05:00:00+07:00'),
          endTime: new Date('2026-12-03T06:00:00+07:00'),
          timezone: 'Asia/Ho_Chi_Minh',
          courtId,
          rules: baseRules,
        }),
      ).toThrow('PRICING_RULE_MISSING');
    });
  });
});
