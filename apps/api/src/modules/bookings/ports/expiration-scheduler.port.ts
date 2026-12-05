export const EXPIRATION_SCHEDULER_PORT = 'EXPIRATION_SCHEDULER_PORT';
export const BOOKING_EXPIRATION_QUEUE = 'booking-expiration';

export interface ExpirationSchedulerPort {
  scheduleExpiration(bookingId: string, expiresAt: Date): Promise<void>;
  cancelExpiration(bookingId: string): Promise<void>;
}
