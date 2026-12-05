import { INestApplicationContext, Injectable, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { Server, ServerOptions } from 'socket.io';
import { getAllowedOrigins } from '../../../common/env.config';
import {
  CourtSlotUpdatedEvent,
  RealtimeBroadcasterPort,
} from '../ports/realtime-broadcaster.port';
import { RealtimeGateway } from '../realtime.gateway';

@Injectable()
export class SocketIoRealtimeAdapter implements RealtimeBroadcasterPort {
  constructor(private readonly gateway: RealtimeGateway) {}

  broadcastCourtSlotUpdated(event: CourtSlotUpdatedEvent): void {
    this.gateway.emitCourtSlotUpdated(event);
  }
}

async function closeRedisClient(client: Redis | null): Promise<void> {
  if (!client) {
    return;
  }
  if (client.status === 'ready' || client.status === 'connect') {
    await client.quit();
  } else if (client.status !== 'end') {
    client.disconnect();
  }
}

export class RedisIoAdapter extends IoAdapter {
  private readonly adapterLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;

  constructor(appOrHttpServer: INestApplicationContext) {
    super(appOrHttpServer);
  }

  async connectToRedis(redisUrl?: string): Promise<void> {
    const url = redisUrl || process.env.REDIS_URL || 'redis://localhost:6379';
    let initialConnected = false;

    const pub = new Redis(url, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      connectTimeout: 5000,
      retryStrategy: (times) => {
        if (!initialConnected && times > 3) {
          return null;
        }
        return Math.min(times * 100, 2000);
      },
    });
    const sub = pub.duplicate();

    const onRedisError = (err: Error) => {
      this.adapterLogger.warn(`Socket.IO Redis client error: ${err.message}`);
    };
    pub.on('error', onRedisError);
    sub.on('error', onRedisError);

    try {
      await Promise.all([pub.connect(), sub.connect()]);
      initialConnected = true;
      this.pubClient = pub;
      this.subClient = sub;
      this.adapterConstructor = createAdapter(pub, sub);
    } catch (error) {
      await Promise.allSettled([closeRedisClient(pub), closeRedisClient(sub)]);
      this.adapterLogger.warn(
        `Failed to connect Socket.IO Redis adapter; falling back to default in-memory adapter: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  override createIOServer(port: number | undefined, options?: ServerOptions): Server {
    const allowedOrigins = getAllowedOrigins();
    const server = super.createIOServer(port, {
      ...options,
      cors: options?.cors ?? {
        origin: allowedOrigins,
        credentials: true,
      },
    }) as Server;

    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }

    return server;
  }

  async disconnectRedis(): Promise<void> {
    const pub = this.pubClient;
    const sub = this.subClient;
    this.pubClient = null;
    this.subClient = null;
    this.adapterConstructor = undefined;

    await Promise.allSettled([closeRedisClient(pub), closeRedisClient(sub)]);
  }

  override async close(server: Parameters<IoAdapter['close']>[0]): Promise<void> {
    await super.close(server);
    await this.disconnectRedis();
  }
}
