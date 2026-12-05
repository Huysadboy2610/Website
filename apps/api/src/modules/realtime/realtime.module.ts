import { Module } from '@nestjs/common';
import { SocketIoRealtimeAdapter } from './adapters/socket-io-realtime.adapter';
import { REALTIME_BROADCASTER_PORT } from './ports/realtime-broadcaster.port';
import { RealtimeGateway } from './realtime.gateway';

@Module({
  providers: [
    RealtimeGateway,
    SocketIoRealtimeAdapter,
    {
      provide: REALTIME_BROADCASTER_PORT,
      useExisting: SocketIoRealtimeAdapter,
    },
  ],
  exports: [REALTIME_BROADCASTER_PORT, RealtimeGateway, SocketIoRealtimeAdapter],
})
export class RealtimeModule {}
