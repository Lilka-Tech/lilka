import { BadRequestException, Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { StripeEventService } from '../../domain/services/stripe-event.service';

type RawBodyRequest = FastifyRequest & { rawBody?: Buffer };

@Controller('webhook')
export class StripeWebhookController {
  constructor(private readonly events: StripeEventService) {}

  @Post('stripe')
  @HttpCode(200)
  async receive(@Req() request: RawBodyRequest, @Headers('stripe-signature') signature?: string) {
    if (!request.rawBody || !signature) throw new BadRequestException('Raw body and Stripe-Signature are required');
    return this.events.receive(request.rawBody.toString('utf8'), signature);
  }
}
