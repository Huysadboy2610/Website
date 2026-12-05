import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker } from 'bullmq';
import {
  type ExpireBookingJobData,
  parseRedisConnectionOptions,
} from './adapters/bullmq-expiration.adapter';
import { BookingEngineService } from './booking-engine.service';
import { BOOKING_EXPIRATION_QUEUE } from './ports/expiration-scheduler.port';

@Injectable()
export class BookingExpirationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingExpirationWorker.name);
  private worker: Worker<ExpireBookingJobData> | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly bookingEngine: BookingEngineService,
  ) {}

  async processExpirationJob(data: ExpireBookingJobData): Promise<boolean> {
    return this.bookingEngine.expireBooking(data.bookingId);
  }

  onModuleInit(): void {
    const disabled =
      this.configService.get<string>('DISABLE_BACKGROUND_WORKERS') === 'true' ||
      process.env.DISABLE_BACKGROUND_WORKERS === 'true';

    if (disabled) {
      return;
    }

    const redisUrl =
      this.configService.get<string>('REDIS_URL') ||
      process.env.REDIS_URL ||
      'redis://localhost:6379';

    this.worker = new Worker<ExpireBookingJobData>(
      BOOKING_EXPIRATION_QUEUE,
      async (job) => this.processExpirationJob(job.data),
      {
        connection: parseRedisConnectionOptions(redisUrl),
        concurrency: 5,
      },
    );

    this.worker.on('error', (err) => {
      this.logger.error(`BookingExpirationWorker error: ${err.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      const workerToClose = this.worker;
      this.worker = null;
      await workerToClose.close();
    }
  }
}
