import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { BookingEngineService } from './booking-engine.service';
import { BookingExpirationWorker } from './booking-expiration.worker';
import { BookingInfraModule } from './booking-infra.module';
import { BookingSweeperCron } from './booking-sweeper.cron';
import { BookingsController } from './bookings.controller';

@Module({
  imports: [AuthModule, BookingInfraModule, PromotionsModule, RealtimeModule],
  controllers: [BookingsController],
  providers: [BookingEngineService, BookingExpirationWorker, BookingSweeperCron],
  exports: [BookingEngineService, BookingExpirationWorker, BookingSweeperCron],
})
export class BookingsModule {}
