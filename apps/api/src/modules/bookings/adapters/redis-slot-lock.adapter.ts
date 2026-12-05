import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RedisService } from '../../../common/redis.service';
import { LockHandle, SlotLockPort } from '../ports/slot-lock.port';

const ACQUIRE_LOCK_LUA = `
for i = 1, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then return 0 end
end
for i = 1, #KEYS do
  redis.call('SET', KEYS[i], ARGV[1], 'PX', ARGV[2])
end
return 1
`;

const RELEASE_LOCK_LUA = `
local deleted = 0
for i = 1, #KEYS do
  if redis.call('GET', KEYS[i]) == ARGV[1] then
    deleted = deleted + redis.call('DEL', KEYS[i])
  end
end
return deleted
`;

@Injectable()
export class RedisSlotLockAdapter implements SlotLockPort {
  constructor(private readonly redisService: RedisService) {}

  async acquire(
    courtId: string,
    buckets: number[],
    ttlMs: number,
  ): Promise<LockHandle | null> {
    const uniqueSortedBuckets = Array.from(new Set(buckets)).sort((a, b) => a - b);
    if (uniqueSortedBuckets.length === 0) {
      throw new RangeError('buckets must not be empty');
    }

    const safeTtlMs = Math.floor(ttlMs);
    if (!Number.isFinite(safeTtlMs) || safeTtlMs <= 0) {
      throw new RangeError('ttlMs must be a positive integer');
    }

    const keys = uniqueSortedBuckets.map(
      (bucketEpoch) => `lock:court:${courtId}:${bucketEpoch}`,
    );
    const token = randomUUID();
    const client = this.redisService.getClient();

    const acquired = await client.eval(
      ACQUIRE_LOCK_LUA,
      keys.length,
      ...keys,
      token,
      String(safeTtlMs),
    );

    if (Number(acquired) !== 1) {
      return null;
    }

    return { courtId, keys, token };
  }

  async release(handle: LockHandle): Promise<void> {
    if (!handle.keys.length) {
      return;
    }

    const client = this.redisService.getClient();
    await client.eval(
      RELEASE_LOCK_LUA,
      handle.keys.length,
      ...handle.keys,
      handle.token,
    );
  }
}
