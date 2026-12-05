import { randomUUID } from 'node:crypto';
import { LockHandle, SlotLockPort } from '../ports/slot-lock.port';

interface LockEntry {
  token: string;
  expiresAt: number;
}

export class InMemorySlotLockAdapter implements SlotLockPort {
  private readonly locks = new Map<string, LockEntry>();

  constructor(private bypassMode = false) {}

  setBypassMode(enabled: boolean): void {
    this.bypassMode = enabled;
  }

  isBypassMode(): boolean {
    return this.bypassMode;
  }

  clear(): void {
    this.locks.clear();
  }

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

    if (this.bypassMode) {
      return { courtId, keys, token };
    }

    const now = Date.now();
    for (const key of keys) {
      const existing = this.locks.get(key);
      if (existing && existing.expiresAt > now) {
        return null;
      }
    }

    const expiresAt = now + safeTtlMs;
    for (const key of keys) {
      this.locks.set(key, { token, expiresAt });
    }

    return { courtId, keys, token };
  }

  async release(handle: LockHandle): Promise<void> {
    if (this.bypassMode || handle.keys.length === 0) {
      return;
    }

    for (const key of handle.keys) {
      const existing = this.locks.get(key);
      if (existing && existing.token === handle.token) {
        this.locks.delete(key);
      }
    }
  }
}
