import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PinoLogger } from 'nestjs-pino';
import { HandleStripeWebhookUseCase } from '../../domain/use-cases/handle-stripe-webhook.use-case';

@Injectable()
export class StripeWebhookRouteAdapter implements OnModuleInit {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly handleStripeWebhookUseCase: HandleStripeWebhookUseCase,
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit() {
    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();

    fastify.post('/webhook/stripe', async (request: FastifyRequest, reply: FastifyReply) => {
      this.logger.info('StripeWebhookRouteAdapter: incoming Stripe webhook');
      const signature = request.headers['stripe-signature'] as string | undefined;
      if (!signature) {
        return reply.status(400).send({ error: 'Missing Stripe signature' });
      }
      const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody ?? JSON.stringify(request.body ?? {});
      const result = await this.handleStripeWebhookUseCase.execute(rawBody, signature);
      return reply.send(result);
    });
  }
}
