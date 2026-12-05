import { BookingStatus } from '@pickleslot/shared';

export const REALTIME_BROADCASTER_PORT = 'REALTIME_BROADCASTER_PORT';

export interface CourtSlotUpdatedEvent {
  venueId: string;
  courtId: string;
  date: string;
  bookingId: string;
  status: BookingStatus;
  startTime: string;
  endTime: string;
}

export interface RealtimeBroadcasterPort {
  broadcastCourtSlotUpdated(event: CourtSlotUpdatedEvent): void;
}
