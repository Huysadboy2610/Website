import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  AdminPromotionsController,
  OptionalJwtAuthGuard,
  OwnerPromotionsController,
  PublicPromotionsController,
} from './promotions.controller';
import { PromotionsService } from './promotions.service';

@Module({
  imports: [AuthModule],
  controllers: [
    PublicPromotionsController,
    AdminPromotionsController,
    OwnerPromotionsController,
  ],
  providers: [PromotionsService, OptionalJwtAuthGuard],
  exports: [PromotionsService],
})
export class PromotionsModule {}
