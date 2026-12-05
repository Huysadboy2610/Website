export const SLOT_LOCK_PORT = 'SLOT_LOCK_PORT';

export interface LockHandle {
  courtId: string;
  keys: string[];
  token: string;
}

export interface SlotLockPort {
  acquire(courtId: string, buckets: number[], ttlMs: number): Promise<LockHandle | null>;
  release(handle: LockHandle): Promise<void>;
}
