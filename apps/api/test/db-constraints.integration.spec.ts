import { randomUUID } from 'node:crypto';
import { BookingStatus, DiscountType, PrismaClient, PromotionType } from '@prisma/client';
import { loadRootEnvIfNeeded } from '../src/common/env.config';

loadRootEnvIfNeeded();

function extractPgSqlState(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const err = error as {
    code?: string;
    meta?: { code?: string; message?: string };
    message?: string;
  };
  if (err.meta?.code) {
    return err.meta.code;
  }
  const text = `${err.meta?.message ?? ''} ${err.message ?? ''}`;
  const match = text.match(/SQLSTATE\s*[:=]?\s*([0-9A-Z]{5})|\b(23P01|23514|23505)\b/i);
  return match ? (match[1] ?? match[2])?.toUpperCase() : undefined;
}

describe('PostgreSQL storage invariants', () => {
  const prisma = new PrismaClient();
  const createdBookingIds: string[] = [];
  const createdPromotionIds: string[] = [];

  let courtId: string;
  let venueId: string;
  let customerId: string;
  let adminId: string;

  beforeAll(async () => {
    await prisma.$connect();

    const venue = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'thao-dien-pickleball-club' },
      include: { courts: { take: 1, orderBy: { displayOrder: 'asc' } } },
    });
    const customer = await prisma.user.findUniqueOrThrow({
      where: { email: 'player1@pickleslot.vn' },
    });
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@pickleslot.vn' },
    });

    venueId = venue.id;
    courtId = venue.courts[0].id;
    customerId = customer.id;
    adminId = admin.id;
  });

  afterAll(async () => {
    if (createdBookingIds.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdPromotionIds.length > 0) {
      await prisma.promotion.deleteMany({
        where: { id: { in: createdPromotionIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('blocks overlapping PENDING_PAYMENT bookings with SQLSTATE 23P01, allows adjacent slots, and releases slot when EXPIRED', async () => {
    const firstId = randomUUID();
    const adjacentId = randomUUID();
    const rebookId = randomUUID();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    // Use a far-future test date to avoid colliding with real/other bookings
    const t1800 = new Date('2099-01-15T11:00:00.000Z'); // 18:00 +07:00
    const t1830 = new Date('2099-01-15T11:30:00.000Z'); // 18:30 +07:00
    const t1900 = new Date('2099-01-15T12:00:00.000Z'); // 19:00 +07:00
    const t1930 = new Date('2099-01-15T12:30:00.000Z'); // 19:30 +07:00
    const t2000 = new Date('2099-01-15T13:00:00.000Z'); // 20:00 +07:00

    // 1. Insert 18:00-19:00 PENDING_PAYMENT -> succeeds
    await prisma.booking.create({
      data: {
        id: firstId,
        code: `TEST-${firstId.slice(0, 8)}`,
        courtId,
        venueId,
        customerId,
        startTime: t1800,
        endTime: t1900,
        subtotalPriceVnd: 240000,
        discountAmountVnd: 0,
        totalPriceVnd: 240000,
        priceBreakdown: [],
        status: BookingStatus.PENDING_PAYMENT,
        expiresAt,
      },
    });
    createdBookingIds.push(firstId);

    // 2. Insert adjacent 19:00-20:00 PENDING_PAYMENT -> succeeds (half-open '[)' range)
    await prisma.booking.create({
      data: {
        id: adjacentId,
        code: `TEST-${adjacentId.slice(0, 8)}`,
        courtId,
        venueId,
        customerId,
        startTime: t1900,
        endTime: t2000,
        subtotalPriceVnd: 240000,
        discountAmountVnd: 0,
        totalPriceVnd: 240000,
        priceBreakdown: [],
        status: BookingStatus.PENDING_PAYMENT,
        expiresAt,
      },
    });
    createdBookingIds.push(adjacentId);

    // 3. Insert overlapping 18:30-19:30 PENDING_PAYMENT -> fails with SQLSTATE 23P01
    let overlapError: unknown;
    try {
      await prisma.$executeRaw`
        INSERT INTO bookings (
          id, code, court_id, venue_id, customer_id,
          start_time, end_time, subtotal_price_vnd, discount_amount_vnd,
          total_price_vnd, price_breakdown, status, expires_at
        ) VALUES (
          ${randomUUID()}::uuid,
          ${'TEST-OVERLAP-' + Date.now()},
          ${courtId}::uuid,
          ${venueId}::uuid,
          ${customerId}::uuid,
          ${t1830},
          ${t1930},
          240000,
          0,
          240000,
          '[]'::jsonb,
          'PENDING_PAYMENT'::"BookingStatus",
          ${expiresAt}
        )
      `;
    } catch (err) {
      overlapError = err;
    }

    expect(overlapError).toBeDefined();
    expect(extractPgSqlState(overlapError)).toBe('23P01');

    // 4. Move both active bookings to EXPIRED -> frees the slot for 18:30-19:30
    await prisma.booking.updateMany({
      where: { id: { in: [firstId, adjacentId] } },
      data: { status: BookingStatus.EXPIRED },
    });

    await prisma.booking.create({
      data: {
        id: rebookId,
        code: `TEST-${rebookId.slice(0, 8)}`,
        courtId,
        venueId,
        customerId,
        startTime: t1830,
        endTime: t1930,
        subtotalPriceVnd: 240000,
        discountAmountVnd: 0,
        totalPriceVnd: 240000,
        priceBreakdown: [],
        status: BookingStatus.PENDING_PAYMENT,
        expiresAt,
      },
    });
    createdBookingIds.push(rebookId);
  });

  it('blocks promotions.used_count > max_uses via CHECK constraint with SQLSTATE 23514', async () => {
    const promoId = randomUUID();
    const now = new Date();
    const later = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    await prisma.promotion.create({
      data: {
        id: promoId,
        venueId: null,
        createdBy: adminId,
        type: PromotionType.VOUCHER_CODE,
        code: `TESTCHK${promoId.slice(0, 6).toUpperCase()}`,
        name: 'Test CHECK Limit Promo',
        discountType: DiscountType.FIXED_VND,
        discountValue: 10000,
        maxUses: 2,
        usedCount: 2,
        perUserLimit: 1,
        startsAt: now,
        endsAt: later,
        isActive: true,
      },
    });
    createdPromotionIds.push(promoId);

    let checkError: unknown;
    try {
      await prisma.$executeRaw`
        UPDATE promotions
        SET used_count = max_uses + 1
        WHERE id = ${promoId}::uuid
      `;
    } catch (err) {
      checkError = err;
    }

    expect(checkError).toBeDefined();
    expect(extractPgSqlState(checkError)).toBe('23514');
  });

  it('blocks case-insensitive duplicate promotions.code via unique index with SQLSTATE 23505', async () => {
    const duplicatePromoId = randomUUID();
    const now = new Date();
    const later = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    let uniqueError: unknown;
    try {
      await prisma.$executeRaw`
        INSERT INTO promotions (
          id, venue_id, created_by, type, code, name,
          discount_type, discount_value, min_booking_amount_vnd,
          max_uses, used_count, per_user_limit, starts_at, ends_at, is_active
        ) VALUES (
          ${duplicatePromoId}::uuid,
          NULL,
          ${adminId}::uuid,
          'VOUCHER_CODE'::"PromotionType",
          'pickle50',
          'Duplicate lowercase PICKLE50',
          'PERCENTAGE'::"DiscountType",
          20,
          0,
          10,
          0,
          1,
          ${now},
          ${later},
          true
        )
      `;
      createdPromotionIds.push(duplicatePromoId);
    } catch (err) {
      uniqueError = err;
    }

    expect(uniqueError).toBeDefined();
    expect(extractPgSqlState(uniqueError)).toBe('23505');
  });
});
