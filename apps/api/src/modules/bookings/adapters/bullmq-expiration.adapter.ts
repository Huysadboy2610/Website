import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConnectionOptions, Queue } from 'bullmq';
import {
  BOOKING_EXPIRATION_QUEUE,
  ExpirationSchedulerPort,
} from '../ports/expiration-scheduler.port';

export interface ExpireBookingJobData {
  bookingId: string;
}

export function parseRedisConnectionOptions(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbPath = parsed.pathname.replace(/^\//, '');
  const db = dbPath ? Number.parseInt(dbPath, 10) : undefined;

  return {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: db !== undefined && Number.isFinite(db) ? db : undefined,
    tls: parsed.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

@Injectable()
export class BullMqExpirationAdapter
  implements ExpirationSchedulerPort, OnModuleDestroy
{
  private queue: Queue<ExpireBookingJobData> | null = null;
  private readonly redisUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.redisUrl =
      this.configService.get<string>('REDIS_URL') ||
      process.env.REDIS_URL ||
      'redis://localhost:6379';
  }

  private getQueue(): Queue<ExpireBookingJobData> {
    if (!this.queue) {
      this.queue = new Queue<ExpireBookingJobData>(BOOKING_EXPIRATION_QUEUE, {
        connection: parseRedisConnectionOptions(this.redisUrl),
      });
    }
    return this.queue;
  }

  async scheduleExpiration(bookingId: string, expiresAt: Date): Promise<void> {
    const delay = Math.max(0, expiresAt.getTime() - Date.now());
    await this.getQueue().add(
      'expire-booking',
      { bookingId },
      {
        delay,
        jobId: `expire-${bookingId}`,
        removeOnComplete: true,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
      },
    );
  }

  async cancelExpiration(bookingId: string): Promise<void> {
    const job = await this.getQueue().getJob(`expire-${bookingId}`);
    if (!job) {
      return;
    }

    const state = await job.getState();
    if (state === 'waiting' || state === 'delayed' || state === 'prioritized') {
      try {
        await job.remove();
      } catch {
        // Ignore race where job already moved to active or was removed.
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      const queueToClose = this.queue;
      this.queue = null;
      await queueToClose.close();
    }
  }
}
