import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getAllowedOrigins } from './common/env.config';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { RedisIoAdapter } from './modules/realtime/adapters/socket-io-realtime.adapter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: getAllowedOrigins(),
    credentials: true,
  });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new HttpExceptionFilter());

  const configService = app.get(ConfigService);
  const redisUrl =
    configService.get<string>('REDIS_URL') || process.env.REDIS_URL;
  const redisIoAdapter = new RedisIoAdapter(app);
  if (process.env.NODE_ENV !== 'test' && redisUrl) {
    try {
      await redisIoAdapter.connectToRedis(redisUrl);
    } catch {
      // RedisIoAdapter logs a warning and gracefully falls back to in-memory Socket.IO adapter.
    }
  }
  app.useWebSocketAdapter(redisIoAdapter);

  const port = Number.parseInt(process.env.API_PORT || '4000', 10);
  await app.listen(port);
}

void bootstrap();
