import { Module } from '@nestjs/common';
import { BullMqExpirationAdapter } from './adapters/bullmq-expiration.adapter';
import { RedisSlotLockAdapter } from './adapters/redis-slot-lock.adapter';
import { EXPIRATION_SCHEDULER_PORT } from './ports/expiration-scheduler.port';
import { SLOT_LOCK_PORT } from './ports/slot-lock.port';

@Module({
  providers: [
    RedisSlotLockAdapter,
    BullMqExpirationAdapter,
    {
      provide: SLOT_LOCK_PORT,
      useExisting: RedisSlotLockAdapter,
    },
    {
      provide: EXPIRATION_SCHEDULER_PORT,
      useExisting: BullMqExpirationAdapter,
    },
  ],
  exports: [
    SLOT_LOCK_PORT,
    EXPIRATION_SCHEDULER_PORT,
    RedisSlotLockAdapter,
    BullMqExpirationAdapter,
  ],
})
export class BookingInfraModule {}
