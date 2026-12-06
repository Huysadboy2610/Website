import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CommonModule } from './common/common.module';
import { HealthController } from './common/health.controller';
import { AuthModule } from './modules/auth/auth.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AvailabilityModule } from './modules/availability/availability.module';
import { BookingInfraModule } from './modules/bookings/booking-infra.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PromotionsModule } from './modules/promotions/promotions.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { VenuesModule } from './modules/venues/venues.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const rawLimit = Number.parseInt(
          config.get<string>('THROTTLE_LIMIT') || process.env.THROTTLE_LIMIT || '120',
          10,
        );
        const rawTtl = Number.parseInt(
          config.get<string>('THROTTLE_TTL_MS') || process.env.THROTTLE_TTL_MS || '60000',
          10,
        );
        return [
          {
            ttl: Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : 60_000,
            limit: Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 120,
          },
        ];
      },
    }),
    CommonModule,
    AuthModule,
    VenuesModule,
    PromotionsModule,
    BookingInfraModule,
    BookingsModule,
    PaymentsModule,
    RealtimeModule,
    AvailabilityModule,
    AnalyticsModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
