import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { RedisService } from '../../common/redis.service';
import { BookingEngineService } from './booking-engine.service';

@Injectable()
export class BookingSweeperCron implements OnModuleDestroy {
  static readonly LEADER_LOCK_KEY = 'lock:cron:booking-sweeper';
  static readonly LEADER_LOCK_TTL_SECONDS = 50;

  private readonly logger = new Logger(BookingSweeperCron.name);
  private readonly instanceId = randomUUID();
  private destroyed = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly bookingEngine: BookingEngineService,
  ) {}

  @Cron('*/1 * * * *', { name: 'booking-expiration-sweeper' })
  async handleCron(): Promise<void> {
    const disabled =
      this.configService.get<string>('DISABLE_BACKGROUND_WORKERS') === 'true' ||
      process.env.DISABLE_BACKGROUND_WORKERS === 'true';

    if (this.destroyed || disabled) {
      return;
    }

    try {
      await this.runSweepWithLeaderLock();
    } catch (error) {
      this.logger.error(
        `BookingSweeperCron failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async runSweepWithLeaderLock(batchSize = 50): Promise<number> {
    const client = this.redisService.getClient();
    const acquired = await client.set(
      BookingSweeperCron.LEADER_LOCK_KEY,
      this.instanceId,
      'EX',
      BookingSweeperCron.LEADER_LOCK_TTL_SECONDS,
      'NX',
    );

    if (acquired !== 'OK') {
      return 0;
    }

    return this.bookingEngine.sweepExpiredBookings(batchSize);
  }

  onModuleDestroy(): void {
    this.destroyed = true;
  }
}
