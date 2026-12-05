import {
  canCancelConfirmedBooking,
  formatBookingDateTimeRange,
  getSafeNextPath,
} from './booking-types';

describe('booking-types helpers', () => {
  describe('getSafeNextPath', () => {
    it('accepts safe relative paths with query strings', () => {
      expect(getSafeNextPath('/my-bookings')).toBe('/my-bookings');
      expect(getSafeNextPath('/venues/san-pickleball-q7?date=2026-12-10')).toBe(
        '/venues/san-pickleball-q7?date=2026-12-10',
      );
    });

    it('rejects open-redirect payloads and non-relative URLs', () => {
      expect(getSafeNextPath(null)).toBeNull();
      expect(getSafeNextPath('')).toBeNull();
      expect(getSafeNextPath('//evil.com')).toBeNull();
      expect(getSafeNextPath('/\\evil.com')).toBeNull();
      expect(getSafeNextPath('https://evil.com/phish')).toBeNull();
      expect(getSafeNextPath('javascript:alert(1)')).toBeNull();
      expect(getSafeNextPath('/safe\nLocation: https://evil.com')).toBeNull();
    });
  });

  describe('canCancelConfirmedBooking', () => {
    it('allows cancellation when startTime is at least 2 hours in the future', () => {
      const now = Date.parse('2026-12-10T10:00:00.000Z');
      expect(
        canCancelConfirmedBooking('2026-12-10T12:00:00.000Z', now),
      ).toBe(true);
      expect(
        canCancelConfirmedBooking('2026-12-10T14:30:00.000Z', now),
      ).toBe(true);
    });

    it('blocks cancellation when startTime is less than 2 hours away or in the past', () => {
      const now = Date.parse('2026-12-10T10:00:00.000Z');
      expect(
        canCancelConfirmedBooking('2026-12-10T11:59:59.000Z', now),
      ).toBe(false);
      expect(
        canCancelConfirmedBooking('2026-12-10T09:00:00.000Z', now),
      ).toBe(false);
    });
  });

  describe('formatBookingDateTimeRange', () => {
    it('formats date and time range in Asia/Ho_Chi_Minh timezone', () => {
      const result = formatBookingDateTimeRange(
        '2026-12-10T11:00:00.000Z',
        '2026-12-10T12:30:00.000Z',
        'Asia/Ho_Chi_Minh',
      );
      expect(result.timeRangeLabel).toBe('18:00 – 19:30');
      expect(result.dateLabel).toContain('10/12/2026');
    });
  });
});
