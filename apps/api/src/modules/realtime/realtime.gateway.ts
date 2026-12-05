import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { getAllowedOrigins } from '../../common/env.config';
import { CourtSlotUpdatedEvent } from './ports/realtime-broadcaster.port';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface VenueDateRoomPayload {
  venueId: string;
  date: string;
}

export function buildVenueDateRoom(venueId: string, date: string): string {
  return `venue:${venueId}:date:${date}`;
}

@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      const allowed = getAllowedOrigins();
      if (!origin || allowed.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  },
})
export class RealtimeGateway {
  @WebSocketServer()
  server?: Server;

  @SubscribeMessage('venue:join')
  async handleVenueJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: VenueDateRoomPayload,
  ): Promise<{ ok: boolean; room?: string; error?: string }> {
    const validated = this.validateRoomPayload(payload);
    if (!validated) {
      return { ok: false, error: 'Invalid venueId or date (expected YYYY-MM-DD)' };
    }

    const room = buildVenueDateRoom(validated.venueId, validated.date);
    await client.join(room);
    return { ok: true, room };
  }

  @SubscribeMessage('venue:leave')
  async handleVenueLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: VenueDateRoomPayload,
  ): Promise<{ ok: boolean; room?: string; error?: string }> {
    const validated = this.validateRoomPayload(payload);
    if (!validated) {
      return { ok: false, error: 'Invalid venueId or date (expected YYYY-MM-DD)' };
    }

    const room = buildVenueDateRoom(validated.venueId, validated.date);
    await client.leave(room);
    return { ok: true, room };
  }

  emitCourtSlotUpdated(event: CourtSlotUpdatedEvent): void {
    if (!this.server) {
      return;
    }

    const room = buildVenueDateRoom(event.venueId, event.date);
    this.server.to(room).emit('court.slot.updated', event);
  }

  private validateRoomPayload(
    payload: unknown,
  ): { venueId: string; date: string } | null {
    if (typeof payload !== 'object' || payload === null) {
      return null;
    }

    const candidate = payload as Partial<VenueDateRoomPayload>;
    const venueId =
      typeof candidate.venueId === 'string' ? candidate.venueId.trim() : '';
    const date = typeof candidate.date === 'string' ? candidate.date.trim() : '';

    if (!venueId || !DATE_REGEX.test(date)) {
      return null;
    }

    return { venueId, date };
  }
}
