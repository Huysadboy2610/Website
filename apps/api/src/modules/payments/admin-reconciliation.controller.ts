import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@pickleslot/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthUser } from '../auth/types/auth-user.type';
import { PaymentsWebhookService } from './payments-webhook.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminReconciliationController {
  constructor(private readonly paymentsService: PaymentsWebhookService) {}

  @Get('admin/reconciliation')
  @Roles(UserRole.ADMIN)
  async listAdminReconciliation(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    return this.paymentsService.listLatePaymentAlerts(user, status);
  }

  @Post('admin/reconciliation/:txId/refund')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async markRefunded(@Param('txId', new ParseUUIDPipe()) txId: string) {
    return this.paymentsService.markLatePaymentRefunded(txId);
  }

  @Get('owner/late-payment-alerts')
  @Roles(UserRole.OWNER, UserRole.ADMIN)
  async listOwnerLatePaymentAlerts(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    return this.paymentsService.listLatePaymentAlerts(user, status);
  }
}
