import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import {
  BookingStatus,
  DiscountType,
  PaymentStatus,
  PrismaClient,
  PromotionType,
  RedemptionStatus,
} from '@prisma/client';
import {
  BookingStatus as SharedBookingStatus,
  splitIntoThirtyMinBuckets,
  UserRole,
} from '@pickleslot/shared';
import Redis from 'ioredis';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import type { PrismaService } from '../src/common/prisma.service';
import type { RedisService } from '../src/common/redis.service';
import { InMemorySlotLockAdapter } from '../src/modules/bookings/adapters/in-memory-slot-lock.adapter';
import { NoopExpirationAdapter } from '../src/modules/bookings/adapters/noop-expiration.adapter';
import { RedisSlotLockAdapter } from '../src/modules/bookings/adapters/redis-slot-lock.adapter';
import { BookingEngineService } from '../src/modules/bookings/booking-engine.service';
import { BookingExpirationWorker } from '../src/modules/bookings/booking-expiration.worker';
import { BookingSweeperCron } from '../src/modules/bookings/booking-sweeper.cron';
import type { ExpirationSchedulerPort } from '../src/modules/bookings/ports/expiration-scheduler.port';
import type { SlotLockPort } from '../src/modules/bookings/ports/slot-lock.port';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { InMemoryRealtimeAdapter } from '../src/modules/realtime/adapters/in-memory-realtime.adapter';

loadRootEnvIfNeeded();

function getErrorCode(err: unknown): string | undefined {
  if (err instanceof ConflictException) {
    const resp = err.getResponse();
    if (typeof resp === 'object' && resp !== null && 'code' in resp) {
      return String((resp as { code: unknown }).code);
    }
  }
  return undefined;
}

describe('BookingEngineService concurrency & invariants (integration)', () => {
  const prisma = new PrismaClient();
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  let redis: Redis;
  let redisSlotLock: RedisSlotLockAdapter;
  let promotionsService: PromotionsService;

  const createdBookingIds: string[] = [];
  const createdPromotionIds: string[] = [];

  let venueId: string;
  let courtIds: string[] = [];
  let customer1Id: string;
  let adminId: string;

  async function cleanupSyntheticBookings(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }

    const activeRedemptions = await prisma.promotionRedemption.findMany({
      where: {
        bookingId: { in: ids },
        status: { in: [RedemptionStatus.RESERVED, RedemptionStatus.CONSUMED] },
      },
      select: { promotionId: true },
    });

    const decrementByPromo = new Map<string, number>();
    for (const r of activeRedemptions) {
      decrementByPromo.set(
        r.promotionId,
        (decrementByPromo.get(r.promotionId) ?? 0) + 1,
      );
    }

    for (const [promotionId, count] of decrementByPromo.entries()) {
      await prisma.$executeRaw`
        UPDATE promotions
        SET used_count = GREATEST(0, used_count - ${count}), updated_at = NOW()
        WHERE id = ${promotionId}::uuid
      `;
    }

    await prisma.promotionRedemption.deleteMany({
      where: { bookingId: { in: ids } },
    });
    await prisma.paymentTransaction.deleteMany({
      where: { bookingId: { in: ids } },
    });
    await prisma.booking.deleteMany({
      where: { id: { in: ids } },
    });
  }

  function createEngine(options?: {
    slotLock?: SlotLockPort;
    expiration?: ExpirationSchedulerPort;
    realtime?: InMemoryRealtimeAdapter;
  }) {
    const expiration = options?.expiration ?? new NoopExpirationAdapter();
    const realtime = options?.realtime ?? new InMemoryRealtimeAdapter();
    const slotLock = options?.slotLock ?? redisSlotLock;

    const engine = new BookingEngineService(
      prisma as unknown as PrismaService,
      promotionsService,
      slotLock,
      expiration,
      realtime,
    );

    return {
      engine,
      slotLock,
      expiration: expiration as NoopExpirationAdapter,
      realtime,
    };
  }

  beforeAll(async () => {
    await prisma.$connect();
    redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
    await redis.ping();

    const redisServiceStub = {
      getClient: () => redis,
      duplicate: () => redis.duplicate(),
    } as unknown as RedisService;

    redisSlotLock = new RedisSlotLockAdapter(redisServiceStub);
    promotionsService = new PromotionsService(prisma as unknown as PrismaService);

    const venue = await prisma.venue.findUniqueOrThrow({
      where: { slug: 'thao-dien-pickleball-club' },
      include: {
        courts: {
          where: { isActive: true },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });
    venueId = venue.id;
    courtIds = venue.courts.map((c) => c.id);

    const customer1 = await prisma.user.findUniqueOrThrow({
      where: { email: 'player1@pickleslot.vn' },
      select: { id: true },
    });
    customer1Id = customer1.id;

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@pickleslot.vn' },
      select: { id: true },
    });
    adminId = admin.id;
  });

  afterAll(async () => {
    await cleanupSyntheticBookings(createdBookingIds);

    if (createdPromotionIds.length > 0) {
      await prisma.promotionRedemption.deleteMany({
        where: { promotionId: { in: createdPromotionIds } },
      });
      await prisma.promotion.deleteMany({
        where: { id: { in: createdPromotionIds } },
      });
    }

    await prisma.$disconnect();

    if (redis.status === 'ready' || redis.status === 'connect') {
      await redis.quit();
    } else if (redis.status !== 'end') {
      redis.disconnect();
    }
  });

  it('Test A (Two-Layer Race): 20 concurrent holdSlot() calls on identical slot yield strictly 1 winner, 19 x 409, 1 DB row, and clean Redis keys', async () => {
    const { engine, expiration, realtime } = createEngine({
      slotLock: redisSlotLock,
    });

    const courtId = courtIds[0];
    const startTime = '2099-07-10T10:00:00+07:00';
    const endTime = '2099-07-10T11:00:00+07:00';
    const buckets = splitIntoThirtyMinBuckets(startTime, endTime);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        engine.holdSlot({
          customerId: customer1Id,
          courtId,
          startTime,
          endTime,
        }),
      ),
    );

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<BookingEngineService['holdSlot']>>> =>
        r.status === 'fulfilled',
    );
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    for (const item of fulfilled) {
      createdBookingIds.push(item.value.id);
    }

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(19);
    expect(fulfilled[0].value.status).toBe(BookingStatus.PENDING_PAYMENT);
    expect(fulfilled[0].value.paymentTransaction).toBeTruthy();
    expect(fulfilled[0].value.paymentTransaction?.status).toBe(PaymentStatus.PENDING);

    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(ConflictException);
      expect(failure.reason.getStatus()).toBe(409);
      const code = getErrorCode(failure.reason);
      expect(['SLOT_BEING_HELD', 'SLOT_ALREADY_TAKEN']).toContain(code);
    }

    const activeCount = await prisma.booking.count({
      where: {
        courtId,
        startTime: new Date(startTime),
        endTime: new Date(endTime),
        status: { in: [BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED] },
      },
    });
    expect(activeCount).toBe(1);

    // Redis lock keys must be cleaned up
    for (const bucketEpoch of buckets) {
      const exists = await redis.exists(`lock:court:${courtId}:${bucketEpoch}`);
      expect(exists).toBe(0);
    }

    expect(expiration.scheduled).toHaveLength(1);
    expect(expiration.scheduled[0].bookingId).toBe(fulfilled[0].value.id);
    expect(realtime.getEvents()).toHaveLength(1);
    expect(realtime.getEvents()[0].status).toBe(SharedBookingStatus.PENDING_PAYMENT);
  });

  it('Test B (DB Fallback Proof — Redis Bypass): with bypassMode=true, 10 concurrent overlapping holdSlot() calls let strictly 1 succeed and 9 fail with 409 SLOT_ALREADY_TAKEN', async () => {
    const bypassLock = new InMemorySlotLockAdapter(true);
    const { engine } = createEngine({ slotLock: bypassLock });

    const courtId = courtIds[1];
    // Mix of identical and partially overlapping 1-hour windows around 14:30-15:00
    const overlappingSlots = [
      { startTime: '2099-07-11T14:00:00+07:00', endTime: '2099-07-11T15:00:00+07:00' },
      { startTime: '2099-07-11T14:30:00+07:00', endTime: '2099-07-11T15:30:00+07:00' },
      { startTime: '2099-07-11T14:00:00+07:00', endTime: '2099-07-11T15:00:00+07:00' },
      { startTime: '2099-07-11T14:30:00+07:00', endTime: '2099-07-11T15:30:00+07:00' },
      { startTime: '2099-07-11T14:00:00+07:00', endTime: '2099-07-11T15:30:00+07:00' },
      { startTime: '2099-07-11T14:00:00+07:00', endTime: '2099-07-11T15:00:00+07:00' },
      { startTime: '2099-07-11T14:30:00+07:00', endTime: '2099-07-11T15:30:00+07:00' },
      { startTime: '2099-07-11T14:00:00+07:00', endTime: '2099-07-11T15:30:00+07:00' },
      { startTime: '2099-07-11T14:00:00+07:00', endTime: '2099-07-11T15:00:00+07:00' },
      { startTime: '2099-07-11T14:30:00+07:00', endTime: '2099-07-11T15:30:00+07:00' },
    ];

    const results = await Promise.allSettled(
      overlappingSlots.map((slot) =>
        engine.holdSlot({
          customerId: customer1Id,
          courtId,
          startTime: slot.startTime,
          endTime: slot.endTime,
        }),
      ),
    );

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<BookingEngineService['holdSlot']>>> =>
        r.status === 'fulfilled',
    );
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    for (const item of fulfilled) {
      createdBookingIds.push(item.value.id);
    }

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(ConflictException);
      expect(failure.reason.getStatus()).toBe(409);
      expect(getErrorCode(failure.reason)).toBe('SLOT_ALREADY_TAKEN');
    }

    const activeCount = await prisma.booking.count({
      where: {
        courtId,
        startTime: { lt: new Date('2099-07-11T15:30:00+07:00') },
        endTime: { gt: new Date('2099-07-11T14:00:00+07:00') },
        status: { in: [BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED] },
      },
    });
    expect(activeCount).toBe(1);
  });

  it('Test C (Voucher Anti-Oversell Race): 20 concurrent holdSlot() calls on 20 non-overlapping slots with maxUses=5 let strictly 5 succeed and 15 reject with 409 PROMOTION_EXHAUSTED', async () => {
    const voucherCode = `RACE5${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date();
    const promo = await prisma.promotion.create({
      data: {
        venueId,
        createdBy: adminId,
        type: PromotionType.VOUCHER_CODE,
        code: voucherCode,
        name: 'Concurrency Race Voucher',
        discountType: DiscountType.FIXED_VND,
        discountValue: 20000,
        minBookingAmountVnd: 0,
        maxUses: 5,
        usedCount: 0,
        perUserLimit: 5,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        isActive: true,
      },
    });
    createdPromotionIds.push(promo.id);

    const { engine } = createEngine({ slotLock: redisSlotLock });

    // 20 non-overlapping slots: 4 courts x 5 distinct 1-hour windows on 2099-07-12
    const hours = [8, 10, 12, 14, 16];
    const slotInputs: Array<{ courtId: string; startTime: string; endTime: string }> = [];
    for (const courtId of courtIds.slice(0, 4)) {
      for (const hour of hours) {
        const hh = String(hour).padStart(2, '0');
        const nextHh = String(hour + 1).padStart(2, '0');
        slotInputs.push({
          courtId,
          startTime: `2099-07-12T${hh}:00:00+07:00`,
          endTime: `2099-07-12T${nextHh}:00:00+07:00`,
        });
      }
    }
    expect(slotInputs).toHaveLength(20);

    const results = await Promise.allSettled(
      slotInputs.map((slot) =>
        engine.holdSlot({
          customerId: customer1Id,
          courtId: slot.courtId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          voucherCode,
        }),
      ),
    );

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<BookingEngineService['holdSlot']>>> =>
        r.status === 'fulfilled',
    );
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    for (const item of fulfilled) {
      createdBookingIds.push(item.value.id);
    }

    expect(fulfilled).toHaveLength(5);
    expect(rejected).toHaveLength(15);

    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(ConflictException);
      expect(failure.reason.getStatus()).toBe(409);
      expect(getErrorCode(failure.reason)).toBe('PROMOTION_EXHAUSTED');
    }

    const refreshedPromo = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(refreshedPromo.usedCount).toBe(5);

    const redemptionCount = await prisma.promotionRedemption.count({
      where: { promotionId: promo.id, status: RedemptionStatus.RESERVED },
    });
    expect(redemptionCount).toBe(5);
  });

  it('Test D (Idempotent Expiry & Quota Release): racing expireBooking() and sweepExpiredBookings() expires strictly once, marks payment FAILED, releases voucher quota once, frees slot, and emits 1 EXPIRED event', async () => {
    const voucherCode = `EXP${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date();
    const promo = await prisma.promotion.create({
      data: {
        venueId,
        createdBy: adminId,
        type: PromotionType.VOUCHER_CODE,
        code: voucherCode,
        name: 'Expiry Release Voucher',
        discountType: DiscountType.FIXED_VND,
        discountValue: 30000,
        minBookingAmountVnd: 0,
        maxUses: 2,
        usedCount: 0,
        perUserLimit: 2,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        isActive: true,
      },
    });
    createdPromotionIds.push(promo.id);

    const realtime = new InMemoryRealtimeAdapter();
    const { engine } = createEngine({ slotLock: redisSlotLock, realtime });

    const courtId = courtIds[2];
    const startTime = '2099-07-13T09:00:00+07:00';
    const endTime = '2099-07-13T10:00:00+07:00';

    const held = await engine.holdSlot({
      customerId: customer1Id,
      courtId,
      startTime,
      endTime,
      voucherCode,
    });
    createdBookingIds.push(held.id);

    expect(held.status).toBe(BookingStatus.PENDING_PAYMENT);
    const promoAfterHold = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoAfterHold.usedCount).toBe(1);

    // Backdate expires_at to the past so the booking is eligible for expiration
    await prisma.booking.update({
      where: { id: held.id },
      data: { expiresAt: new Date(Date.now() - 2 * 60_000) },
    });

    realtime.clear();

    const [directResult, sweepCount] = await Promise.all([
      engine.expireBooking(held.id),
      engine.sweepExpiredBookings(),
    ]);

    // Exactly one of the two concurrent actors should have expired the booking
    expect((directResult ? 1 : 0) + sweepCount).toBeGreaterThanOrEqual(1);

    const updatedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: held.id },
      include: {
        paymentTransaction: true,
        promotionRedemption: true,
      },
    });
    expect(updatedBooking.status).toBe(BookingStatus.EXPIRED);
    expect(updatedBooking.cancelReason).toBe('PAYMENT_TIMEOUT');
    expect(updatedBooking.cancelledAt).not.toBeNull();
    expect(updatedBooking.paymentTransaction?.status).toBe(PaymentStatus.FAILED);
    expect(updatedBooking.promotionRedemption?.status).toBe(RedemptionStatus.RELEASED);
    expect(updatedBooking.promotionRedemption?.releasedAt).not.toBeNull();

    // Voucher used_count decremented strictly once (back to 0, never negative)
    const promoAfterExpiry = await prisma.promotion.findUniqueOrThrow({
      where: { id: promo.id },
      select: { usedCount: true },
    });
    expect(promoAfterExpiry.usedCount).toBe(0);

    // Strictly 1 EXPIRED realtime broadcast for this booking
    const expiredEvents = realtime
      .getEvents()
      .filter(
        (e) =>
          e.bookingId === held.id && e.status === SharedBookingStatus.EXPIRED,
      );
    expect(expiredEvents).toHaveLength(1);

    // Slot is immediately re-bookable
    const rebooked = await engine.holdSlot({
      customerId: customer1Id,
      courtId,
      startTime,
      endTime,
      voucherCode,
    });
    createdBookingIds.push(rebooked.id);
    expect(rebooked.status).toBe(BookingStatus.PENDING_PAYMENT);
  });

  it('Test E (0 VND Instant Confirm): FIXED_VND voucher >= subtotal creates CONFIRMED booking with CONSUMED redemption and no payment transaction', async () => {
    const voucherCode = `FREE${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date();
    const promo = await prisma.promotion.create({
      data: {
        venueId,
        createdBy: adminId,
        type: PromotionType.VOUCHER_CODE,
        code: voucherCode,
        name: '100% Free Court Voucher',
        discountType: DiscountType.FIXED_VND,
        discountValue: 500000,
        minBookingAmountVnd: 0,
        maxUses: 5,
        usedCount: 0,
        perUserLimit: 5,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        isActive: true,
      },
    });
    createdPromotionIds.push(promo.id);

    const expiration = new NoopExpirationAdapter();
    const realtime = new InMemoryRealtimeAdapter();
    const { engine } = createEngine({
      slotLock: redisSlotLock,
      expiration,
      realtime,
    });

    const courtId = courtIds[3];
    const startTime = '2099-07-14T08:00:00+07:00';
    const endTime = '2099-07-14T09:00:00+07:00';

    const booking = await engine.holdSlot({
      customerId: customer1Id,
      courtId,
      startTime,
      endTime,
      voucherCode,
    });
    createdBookingIds.push(booking.id);

    expect(booking.status).toBe(BookingStatus.CONFIRMED);
    expect(booking.totalPriceVnd).toBe(0);
    expect(booking.discountAmountVnd).toBe(booking.subtotalPriceVnd);
    expect(booking.confirmedAt).not.toBeNull();
    expect(booking.paymentTransaction).toBeNull();

    const dbBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: {
        paymentTransaction: true,
        promotionRedemption: true,
      },
    });
    expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
    expect(dbBooking.paymentTransaction).toBeNull();
    expect(dbBooking.promotionRedemption?.status).toBe(RedemptionStatus.CONSUMED);

    // No expiration job scheduled for already-confirmed 0 VND booking
    expect(expiration.scheduled).toHaveLength(0);
    expect(realtime.getEvents()).toHaveLength(1);
    expect(realtime.getEvents()[0].status).toBe(SharedBookingStatus.CONFIRMED);
  });

  it('BookingSweeperCron acquires Redis NX leader lock and BookingExpirationWorker processes expiration jobs idempotently', async () => {
    const { engine } = createEngine({ slotLock: redisSlotLock });
    const configStub = {
      get: () => undefined,
    } as any;
    const redisServiceStub = {
      getClient: () => redis,
      duplicate: () => redis.duplicate(),
    } as unknown as RedisService;

    await redis.del(BookingSweeperCron.LEADER_LOCK_KEY);

    const sweeperA = new BookingSweeperCron(configStub, redisServiceStub, engine);
    const sweeperB = new BookingSweeperCron(configStub, redisServiceStub, engine);
    const worker = new BookingExpirationWorker(configStub, engine);

    const booking1 = await engine.holdSlot({
      customerId: customer1Id,
      courtId: courtIds[0],
      startTime: '2099-07-15T08:00:00+07:00',
      endTime: '2099-07-15T09:00:00+07:00',
    });
    const booking2 = await engine.holdSlot({
      customerId: customer1Id,
      courtId: courtIds[0],
      startTime: '2099-07-15T10:00:00+07:00',
      endTime: '2099-07-15T11:00:00+07:00',
    });
    createdBookingIds.push(booking1.id, booking2.id);

    await prisma.booking.updateMany({
      where: { id: { in: [booking1.id, booking2.id] } },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    try {
      // Worker expires booking1 directly
      expect(await worker.processExpirationJob({ bookingId: booking1.id })).toBe(true);
      expect(await worker.processExpirationJob({ bookingId: booking1.id })).toBe(false);

      // SweeperA wins the Redis NX leader lock and expires booking2; SweeperB is skipped
      const sweptA = await sweeperA.runSweepWithLeaderLock();
      const sweptB = await sweeperB.runSweepWithLeaderLock();
      expect(sweptA).toBeGreaterThanOrEqual(1);
      expect(sweptB).toBe(0);

      const ttl = await redis.ttl(BookingSweeperCron.LEADER_LOCK_KEY);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(BookingSweeperCron.LEADER_LOCK_TTL_SECONDS);
    } finally {
      await redis.del(BookingSweeperCron.LEADER_LOCK_KEY);
      sweeperA.onModuleDestroy();
      sweeperB.onModuleDestroy();
      await worker.onModuleDestroy();
    }
  });

  it('Resilience: holdSlot() & cancelBooking() still return committed results and broadcast realtime even when slotLock.release() and BullMQ scheduler throw', async () => {
    const failingReleaseLock: SlotLockPort = {
      acquire: async (courtId, buckets) => ({
        courtId,
        keys: buckets.map((b) => `lock:court:${courtId}:${b}`),
        token: randomUUID(),
      }),
      release: async () => {
        throw new Error('Transient Redis ECONNRESET during release');
      },
    };

    const failingScheduler: ExpirationSchedulerPort = {
      scheduleExpiration: async () => {
        throw new Error('Transient BullMQ outage during scheduleExpiration');
      },
      cancelExpiration: async () => {
        throw new Error('Transient BullMQ outage during cancelExpiration');
      },
    };

    const realtime = new InMemoryRealtimeAdapter();
    const { engine } = createEngine({
      slotLock: failingReleaseLock,
      expiration: failingScheduler,
      realtime,
    });

    const courtId = courtIds[0];
    const startTime = '2099-07-16T08:00:00+07:00';
    const endTime = '2099-07-16T09:00:00+07:00';

    try {
      // 1. Committed holdSlot succeeds despite release() and scheduleExpiration() throwing
      const booking = await engine.holdSlot({
        customerId: customer1Id,
        courtId,
        startTime,
        endTime,
      });
      createdBookingIds.push(booking.id);

      expect(booking.status).toBe(BookingStatus.PENDING_PAYMENT);
      expect(realtime.getEvents()).toHaveLength(1);
      expect(realtime.getEvents()[0]).toMatchObject({
        bookingId: booking.id,
        status: SharedBookingStatus.PENDING_PAYMENT,
      });

      // 2. Overlapping holdSlot preserves 409 SLOT_ALREADY_TAKEN even when slotLock.release() throws
      let conflictError: unknown;
      try {
        await engine.holdSlot({
          customerId: customer1Id,
          courtId,
          startTime,
          endTime,
        });
      } catch (err) {
        conflictError = err;
      }

      expect(conflictError).toBeInstanceOf(ConflictException);
      expect((conflictError as ConflictException).getStatus()).toBe(409);
      expect(getErrorCode(conflictError)).toBe('SLOT_ALREADY_TAKEN');

      // 3. Committed cancelBooking succeeds and broadcasts CANCELLED even when cancelExpiration() throws
      const cancelled = await engine.cancelBooking(booking.id, {
        id: customer1Id,
        email: 'player1@pickleslot.vn',
        role: UserRole.CUSTOMER,
      });

      expect(cancelled.status).toBe(BookingStatus.CANCELLED);
      expect(realtime.getEvents()).toHaveLength(2);
      expect(realtime.getEvents()[1]).toMatchObject({
        bookingId: booking.id,
        status: SharedBookingStatus.CANCELLED,
      });
    } finally {
      const orphans = await prisma.booking.findMany({
        where: {
          courtId,
          startTime: new Date(startTime),
          endTime: new Date(endTime),
        },
        select: { id: true },
      });
      for (const orphan of orphans) {
        if (!createdBookingIds.includes(orphan.id)) {
          createdBookingIds.push(orphan.id);
        }
      }
    }
  });
});
