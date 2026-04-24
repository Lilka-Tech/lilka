import { Controller, Headers, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { HandleStripeWebhookUseCase } from '../../domain/use-cases/handle-stripe-webhook.use-case';

@Controller('/webhook')
export class StripeWebhookController {
  constructor(private readonly handleStripeWebhookUseCase: HandleStripeWebhookUseCase) {}

  @Post('/stripe')
  async handle(@Req() req: FastifyRequest & { rawBody?: Buffer }, @Headers('stripe-signature') signature?: string) {
    if (!signature) throw new Error('Missing Stripe signature');
    return this.handleStripeWebhookUseCase.execute(req.rawBody ?? JSON.stringify(req.body ?? {}), signature);
  }
}
