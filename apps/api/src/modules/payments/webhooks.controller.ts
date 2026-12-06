import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  type RawBodyRequest,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { PaymentsWebhookService } from './payments-webhook.service';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly paymentsService: PaymentsWebhookService) {}

  @Post('mock-payment')
  @HttpCode(HttpStatus.OK)
  async handleMockPaymentWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature: string | undefined,
    @Headers('x-webhook-timestamp') timestamp: string | undefined,
    @Body() body: unknown,
  ) {
    return this.paymentsService.handleWebhook({
      rawBody: req.rawBody,
      signature,
      timestamp,
      parsedBody: body,
    });
  }
}
