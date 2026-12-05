import {
  CourtSlotUpdatedEvent,
  RealtimeBroadcasterPort,
} from '../ports/realtime-broadcaster.port';

export class InMemoryRealtimeAdapter implements RealtimeBroadcasterPort {
  readonly events: CourtSlotUpdatedEvent[] = [];

  broadcastCourtSlotUpdated(event: CourtSlotUpdatedEvent): void {
    this.events.push(event);
  }

  getEvents(): CourtSlotUpdatedEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events.length = 0;
  }
}
