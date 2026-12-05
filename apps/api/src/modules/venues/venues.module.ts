import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminVenuesController } from './admin-venues.controller';
import { OwnerVenuesController } from './owner-venues.controller';
import { PublicVenuesController } from './public-venues.controller';
import { VenuesService } from './venues.service';

@Module({
  imports: [AuthModule],
  controllers: [
    PublicVenuesController,
    OwnerVenuesController,
    AdminVenuesController,
  ],
  providers: [VenuesService],
  exports: [VenuesService],
})
export class VenuesModule {}
