import { ExpirationSchedulerPort } from '../ports/expiration-scheduler.port';

export class NoopExpirationAdapter implements ExpirationSchedulerPort {
  readonly scheduled: Array<{ bookingId: string; expiresAt: Date }> = [];
  readonly cancelled: string[] = [];

  async scheduleExpiration(bookingId: string, expiresAt: Date): Promise<void> {
    this.scheduled.push({ bookingId, expiresAt });
  }

  async cancelExpiration(bookingId: string): Promise<void> {
    this.cancelled.push(bookingId);
  }

  clear(): void {
    this.scheduled.length = 0;
    this.cancelled.length = 0;
  }
}
