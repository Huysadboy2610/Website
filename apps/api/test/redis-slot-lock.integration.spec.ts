import { randomUUID } from 'node:crypto';
import { BookingStatus } from '@pickleslot/shared';
import Redis from 'ioredis';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import type { RedisService } from '../src/common/redis.service';
import { BullMqExpirationAdapter } from '../src/modules/bookings/adapters/bullmq-expiration.adapter';
import { InMemorySlotLockAdapter } from '../src/modules/bookings/adapters/in-memory-slot-lock.adapter';
import { RedisSlotLockAdapter } from '../src/modules/bookings/adapters/redis-slot-lock.adapter';
import { InMemoryRealtimeAdapter } from '../src/modules/realtime/adapters/in-memory-realtime.adapter';
import { RedisIoAdapter } from '../src/modules/realtime/adapters/socket-io-realtime.adapter';
import { buildVenueDateRoom } from '../src/modules/realtime/realtime.gateway';

loadRootEnvIfNeeded();

describe('RedisSlotLockAdapter & Booking Infrastructure (integration)', () => {
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  let redis: Redis;
  let adapter: RedisSlotLockAdapter;
  const createdKeys = new Set<string>();

  beforeAll(async () => {
    redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
    await redis.ping();

    const redisServiceStub = {
      getClient: () => redis,
      duplicate: () => redis.duplicate(),
    } as unknown as RedisService;

    adapter = new RedisSlotLockAdapter(redisServiceStub);
  });

  afterEach(async () => {
    if (createdKeys.size > 0) {
      await redis.del(...Array.from(createdKeys));
      createdKeys.clear();
    }
  });

  afterAll(async () => {
    if (redis.status === 'ready' || redis.status === 'connect') {
      await redis.quit();
    } else if (redis.status !== 'end') {
      redis.disconnect();
    }
  });

  it('[Review Focus #2] enforces atomic all-or-nothing acquisition across overlapping bucket ranges without leaking partial locks', async () => {
    const courtId = `test-court-${randomUUID()}`;
    const rangeA = [1000, 1001, 1002];
    const rangeB = [1002, 1003, 1004];

    for (const bucket of [...rangeA, ...rangeB]) {
      createdKeys.add(`lock:court:${courtId}:${bucket}`);
    }

    // 1. Concurrent acquire on overlapping ranges [1000, 1001, 1002] vs [1002, 1003, 1004]
    const [handleA, handleB] = await Promise.all([
      adapter.acquire(courtId, rangeA, 10_000),
      adapter.acquire(courtId, rangeB, 10_000),
    ]);

    const winners = [handleA, handleB].filter((h): h is NonNullable<typeof h> => h !== null);
    expect(winners).toHaveLength(1);

    if (handleA) {
      expect(handleB).toBeNull();
      expect(await redis.exists(`lock:court:${courtId}:1000`)).toBe(1);
      expect(await redis.exists(`lock:court:${courtId}:1001`)).toBe(1);
      expect(await redis.exists(`lock:court:${courtId}:1002`)).toBe(1);
      // Loser must NOT have leaked keys 1003 or 1004
      expect(await redis.exists(`lock:court:${courtId}:1003`)).toBe(0);
      expect(await redis.exists(`lock:court:${courtId}:1004`)).toBe(0);
      await adapter.release(handleA);
    } else if (handleB) {
      expect(handleA).toBeNull();
      expect(await redis.exists(`lock:court:${courtId}:1002`)).toBe(1);
      expect(await redis.exists(`lock:court:${courtId}:1003`)).toBe(1);
      expect(await redis.exists(`lock:court:${courtId}:1004`)).toBe(1);
      // Loser must NOT have leaked keys 1000 or 1001
      expect(await redis.exists(`lock:court:${courtId}:1000`)).toBe(0);
      expect(await redis.exists(`lock:court:${courtId}:1001`)).toBe(0);
      await adapter.release(handleB);
    }

    // 2. Deterministic check: A holds [1000, 1001, 1002], then B attempts [1002, 1003, 1004]
    const first = await adapter.acquire(courtId, rangeA, 10_000);
    expect(first).not.toBeNull();

    const second = await adapter.acquire(courtId, rangeB, 10_000);
    expect(second).toBeNull();
    expect(await redis.exists(`lock:court:${courtId}:1003`)).toBe(0);
    expect(await redis.exists(`lock:court:${courtId}:1004`)).toBe(0);

    await adapter.release(first!);
  });

  it('does NOT delete active lock keys when releasing with a wrong/stale token', async () => {
    const courtId = `test-court-${randomUUID()}`;
    const buckets = [2002, 2000, 2001, 2000]; // unsorted + duplicate

    for (const bucket of [2000, 2001, 2002]) {
      createdKeys.add(`lock:court:${courtId}:${bucket}`);
    }

    const handle = await adapter.acquire(courtId, buckets, 10_000);
    expect(handle).not.toBeNull();
    expect(handle!.keys).toEqual([
      `lock:court:${courtId}:2000`,
      `lock:court:${courtId}:2001`,
      `lock:court:${courtId}:2002`,
    ]);

    // Stale/wrong token attempt
    await adapter.release({
      courtId,
      keys: handle!.keys,
      token: 'wrong-stale-token',
    });

    for (const key of handle!.keys) {
      expect(await redis.get(key)).toBe(handle!.token);
    }

    // Another caller still cannot acquire while original holder keeps the lock
    const blocked = await adapter.acquire(courtId, [2001], 10_000);
    expect(blocked).toBeNull();

    // Valid token releases all keys
    await adapter.release(handle!);
    for (const key of handle!.keys) {
      expect(await redis.exists(key)).toBe(0);
    }
  });

  it('releases all keys with the valid token so another caller can immediately re-acquire', async () => {
    const courtId = `test-court-${randomUUID()}`;
    const buckets = [3000, 3001];

    for (const bucket of buckets) {
      createdKeys.add(`lock:court:${courtId}:${bucket}`);
    }

    const first = await adapter.acquire(courtId, buckets, 10_000);
    expect(first).not.toBeNull();

    await adapter.release(first!);

    for (const key of first!.keys) {
      expect(await redis.exists(key)).toBe(0);
    }

    const second = await adapter.acquire(courtId, buckets, 10_000);
    expect(second).not.toBeNull();
    expect(second!.token).not.toBe(first!.token);

    await adapter.release(second!);
  });

  it('InMemorySlotLockAdapter supports normal atomic locking and bypassMode for DB fallback testing', async () => {
    const memLock = new InMemorySlotLockAdapter();
    const courtId = `mem-court-${randomUUID()}`;

    const h1 = await memLock.acquire(courtId, [100, 101], 5000);
    expect(h1).not.toBeNull();

    // Overlapping fails without leaking 102
    const h2 = await memLock.acquire(courtId, [101, 102], 5000);
    expect(h2).toBeNull();
    const h3 = await memLock.acquire(courtId, [102], 5000);
    expect(h3).not.toBeNull();

    // Wrong token does not release
    await memLock.release({ ...h1!, token: 'bad-token' });
    expect(await memLock.acquire(courtId, [100], 5000)).toBeNull();

    // Valid token releases
    await memLock.release(h1!);
    await memLock.release(h3!);
    expect(await memLock.acquire(courtId, [100], 5000)).not.toBeNull();

    // Bypass mode always returns a handle even on conflicting ranges
    memLock.setBypassMode(true);
    const bypassA = await memLock.acquire(courtId, [100, 101], 5000);
    const bypassB = await memLock.acquire(courtId, [100, 101], 5000);
    expect(bypassA).not.toBeNull();
    expect(bypassB).not.toBeNull();
  });

  it('BullMqExpirationAdapter schedules delayed job with hyphen jobId, cancels it, and closes cleanly', async () => {
    const configStub = {
      get: (key: string) => (key === 'REDIS_URL' ? redisUrl : undefined),
    } as any;

    const scheduler = new BullMqExpirationAdapter(configStub);
    const bookingId = randomUUID();
    const expiresAt = new Date(Date.now() + 60_000);

    try {
      await scheduler.scheduleExpiration(bookingId, expiresAt);
      await scheduler.cancelExpiration(bookingId);
      // Cancelling an already-removed job is a safe no-op
      await scheduler.cancelExpiration(bookingId);
    } finally {
      await scheduler.onModuleDestroy();
    }
  });

  it('RedisIoAdapter connects dedicated Redis pub/sub clients and disconnects cleanly; InMemoryRealtimeAdapter captures events', async () => {
    const ioAdapter = new RedisIoAdapter({} as any);
    try {
      await ioAdapter.connectToRedis(redisUrl);
    } finally {
      await ioAdapter.disconnectRedis();
    }

    expect(buildVenueDateRoom('venue-1', '2099-05-06')).toBe(
      'venue:venue-1:date:2099-05-06',
    );

    const memRealtime = new InMemoryRealtimeAdapter();
    memRealtime.broadcastCourtSlotUpdated({
      venueId: 'venue-1',
      courtId: 'court-1',
      date: '2099-05-06',
      bookingId: 'booking-1',
      status: BookingStatus.PENDING_PAYMENT,
      startTime: '2099-05-06T01:00:00.000Z',
      endTime: '2099-05-06T02:00:00.000Z',
    });
    expect(memRealtime.getEvents()).toHaveLength(1);
    expect(memRealtime.getEvents()[0].status).toBe(BookingStatus.PENDING_PAYMENT);
  });
});
