import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

describe('HealthController', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns status ok when database and redis respond promptly without leaking timers', async () => {
    jest.useFakeTimers();

    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;
    const redis = {
      getClient: () => ({
        ping: jest.fn().mockResolvedValue('PONG'),
      }),
    } as unknown as RedisService;

    const controller = new HealthController(prisma, redis);
    const result = await controller.check();

    expect(result).toMatchObject({
      status: 'ok',
      database: 'up',
      redis: 'up',
    });
    expect(typeof result.timestamp).toBe('string');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rejects promptly with ServiceUnavailableException (redis: down) when ping hangs past timeout', async () => {
    jest.useFakeTimers();

    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;
    const redis = {
      getClient: () => ({
        ping: jest.fn().mockReturnValue(new Promise<string>(() => {})),
      }),
    } as unknown as RedisService;

    const controller = new HealthController(prisma, redis);

    let outcome: { rejected?: unknown; resolved?: unknown } | undefined;
    const checkPromise = controller.check().then(
      (resolved) => {
        outcome = { resolved };
      },
      (rejected) => {
        outcome = { rejected };
      },
    );

    await jest.advanceTimersByTimeAsync(2000);
    await Promise.race([checkPromise, Promise.resolve()]);

    expect(outcome).toBeDefined();
    expect(outcome?.rejected).toBeInstanceOf(ServiceUnavailableException);
    const err = outcome?.rejected as ServiceUnavailableException;
    expect(err.getResponse()).toMatchObject({
      status: 'degraded',
      database: 'up',
      redis: 'down',
    });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rejects with ServiceUnavailableException (database: down) when database query rejects', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('DB connection refused')),
    } as unknown as PrismaService;
    const redis = {
      getClient: () => ({
        ping: jest.fn().mockResolvedValue('PONG'),
      }),
    } as unknown as RedisService;

    const controller = new HealthController(prisma, redis);

    await expect(controller.check()).rejects.toMatchObject({
      response: {
        status: 'degraded',
        database: 'down',
        redis: 'up',
      },
    });
  });
});
