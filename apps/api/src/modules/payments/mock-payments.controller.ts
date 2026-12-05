import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { PaymentsWebhookService } from './payments-webhook.service';

interface SimulatePaymentBody {
  outcome?: unknown;
}

@Controller('mock-payments')
export class MockPaymentsController {
  constructor(private readonly paymentsService: PaymentsWebhookService) {}

  @Get(':paymentCode')
  async getMockPaymentInfo(@Param('paymentCode') paymentCode: string) {
    return this.paymentsService.getMockPaymentInfo(paymentCode);
  }

  @Post(':paymentCode/simulate')
  @HttpCode(HttpStatus.OK)
  async simulateMockPayment(
    @Param('paymentCode') paymentCode: string,
    @Body() body: unknown,
  ) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Invalid request body');
    }
    const { outcome } = body as SimulatePaymentBody;
    return this.paymentsService.simulateMockPayment(paymentCode, outcome);
  }
}
