import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BookingInfraModule } from '../bookings/booking-infra.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { AdminReconciliationController } from './admin-reconciliation.controller';
import { MockPaymentsController } from './mock-payments.controller';
import { PaymentsWebhookService } from './payments-webhook.service';
import { WebhooksController } from './webhooks.controller';

@Module({
  imports: [AuthModule, BookingInfraModule, PromotionsModule, RealtimeModule],
  controllers: [
    MockPaymentsController,
    WebhooksController,
    AdminReconciliationController,
  ],
  providers: [PaymentsWebhookService],
  exports: [PaymentsWebhookService],
})
export class PaymentsModule {}
