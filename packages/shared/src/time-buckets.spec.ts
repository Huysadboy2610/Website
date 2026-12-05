import { DayType, DiscountType, PromotionType, UserRole } from './enums';
import {
  createBookingSchema,
  createPromotionSchema,
  loginSchema,
  registerSchema,
  upsertPricingScheduleSchema,
} from './schemas';
import { formatVnd, splitIntoThirtyMinBuckets, toVenueLocalParts } from './time-buckets';

describe('time-buckets', () => {
  it('splits 18:00-19:30 UTC+7 into 3 sorted 30-min epoch second buckets', () => {
    const buckets = splitIntoThirtyMinBuckets(
      '2026-12-06T18:00:00+07:00',
      '2026-12-06T19:30:00+07:00',
    );
    expect(buckets).toHaveLength(3);
    expect(buckets[1] - buckets[0]).toBe(1800);
    expect(buckets[2] - buckets[1]).toBe(1800);
    expect(buckets[0]).toBe(Math.floor(Date.parse('2026-12-06T18:00:00+07:00') / 1000));
  });

  it('rejects non-30-min aligned, <60m, >240m, invalid dates, and start >= end', () => {
    // Non-30-min aligned (18:15)
    expect(() =>
      splitIntoThirtyMinBuckets('2026-12-06T18:15:00+07:00', '2026-12-06T19:15:00+07:00'),
    ).toThrow(RangeError);
    // 30m (< 60m)
    expect(() =>
      splitIntoThirtyMinBuckets('2026-12-06T18:00:00+07:00', '2026-12-06T18:30:00+07:00'),
    ).toThrow(RangeError);
    // 270m (> 240m)
    expect(() =>
      splitIntoThirtyMinBuckets('2026-12-06T18:00:00+07:00', '2026-12-06T22:30:00+07:00'),
    ).toThrow(RangeError);
    // start >= end
    expect(() =>
      splitIntoThirtyMinBuckets('2026-12-06T19:00:00+07:00', '2026-12-06T19:00:00+07:00'),
    ).toThrow(RangeError);
    expect(() =>
      splitIntoThirtyMinBuckets('2026-12-06T20:00:00+07:00', '2026-12-06T19:00:00+07:00'),
    ).toThrow(RangeError);
    // Invalid date string
    expect(() =>
      splitIntoThirtyMinBuckets('not-a-date', '2026-12-06T19:00:00+07:00'),
    ).toThrow(RangeError);
  });

  it('resolves 2026-12-04T17:30:00Z in Asia/Ho_Chi_Minh as Saturday 00:30 WEEKEND', () => {
    const parts = toVenueLocalParts(new Date('2026-12-04T17:30:00Z'), 'Asia/Ho_Chi_Minh');
    expect(parts).toEqual({
      dateStr: '2026-12-05',
      minutesFromMidnight: 30,
      dayType: DayType.WEEKEND,
    });
  });

  it('resolves exact local midnight (hour 24 edge case) and weekday properly', () => {
    // 2026-12-02T17:00:00Z is 2026-12-03 00:00:00 in Asia/Ho_Chi_Minh (Thursday = WEEKDAY)
    const parts = toVenueLocalParts(new Date('2026-12-02T17:00:00Z'), 'Asia/Ho_Chi_Minh');
    expect(parts).toEqual({
      dateStr: '2026-12-03',
      minutesFromMidnight: 0,
      dayType: DayType.WEEKDAY,
    });
  });

  it('formats VND integer amounts cleanly', () => {
    expect(formatVnd(150000)).toBe('150.000 ₫');
    expect(formatVnd(0)).toBe('0 ₫');
  });
});

describe('schemas', () => {
  it('rejects ADMIN role in registerSchema and defaults to CUSTOMER', () => {
    const adminAttempt = registerSchema.safeParse({
      email: 'admin@example.com',
      password: 'Password123!',
      fullName: 'Evil Admin',
      role: UserRole.ADMIN,
    });
    expect(adminAttempt.success).toBe(false);

    const customerDefault = registerSchema.parse({
      email: 'player@example.com',
      password: 'Password123!',
      fullName: 'Nguyen Van A',
    });
    expect(customerDefault.role).toBe(UserRole.CUSTOMER);

    const ownerValid = registerSchema.parse({
      email: 'owner@example.com',
      password: 'Password123!',
      fullName: 'Tran Chu San',
      role: UserRole.OWNER,
    });
    expect(ownerValid.role).toBe(UserRole.OWNER);
  });

  it('validates loginSchema and createBookingSchema', () => {
    expect(
      loginSchema.safeParse({ email: 'bad-email', password: '123' }).success,
    ).toBe(false);

    expect(
      createBookingSchema.safeParse({
        courtId: '550e8400-e29b-41d4-a716-446655440000',
        startTime: '2026-12-06T18:00:00+07:00',
        endTime: '2026-12-06T19:00:00+07:00',
        voucherCode: '  PICKLE50  ',
      }).success,
    ).toBe(true);
  });

  it('validates upsertPricingScheduleSchema rules', () => {
    const valid = upsertPricingScheduleSchema.safeParse({
      courtId: null,
      dayType: DayType.WEEKEND,
      rules: [{ startTime: '06:00', endTime: '22:00', pricePerHourVnd: 180000 }],
    });
    expect(valid.success).toBe(true);

    const emptyRules = upsertPricingScheduleSchema.safeParse({
      dayType: DayType.WEEKDAY,
      rules: [],
    });
    expect(emptyRules.success).toBe(false);
  });

  it('rejects PERCENTAGE > 90 and enforces code rules in createPromotionSchema', () => {
    const tooHighPct = createPromotionSchema.safeParse({
      type: PromotionType.VOUCHER_CODE,
      code: 'MEGA95',
      name: 'Mega Sale',
      discountType: DiscountType.PERCENTAGE,
      discountValue: 95,
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-31T23:59:59Z',
    });
    expect(tooHighPct.success).toBe(false);

    const missingCodeForVoucher = createPromotionSchema.safeParse({
      type: PromotionType.VOUCHER_CODE,
      name: 'No Code Voucher',
      discountType: DiscountType.FIXED_VND,
      discountValue: 50000,
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-31T23:59:59Z',
    });
    expect(missingCodeForVoucher.success).toBe(false);

    const codeForAutoCampaign = createPromotionSchema.safeParse({
      type: PromotionType.AUTO_CAMPAIGN,
      code: 'SHOULDNOTEXIST',
      name: 'Auto Sale',
      discountType: DiscountType.PERCENTAGE,
      discountValue: 15,
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-31T23:59:59Z',
    });
    expect(codeForAutoCampaign.success).toBe(false);

    const validVoucher = createPromotionSchema.safeParse({
      type: PromotionType.VOUCHER_CODE,
      code: 'PICKLE50',
      name: 'Pickle 50k',
      discountType: DiscountType.FIXED_VND,
      discountValue: 50000,
      maxUses: 10,
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-31T23:59:59Z',
    });
    expect(validVoucher.success).toBe(true);
  });
});
