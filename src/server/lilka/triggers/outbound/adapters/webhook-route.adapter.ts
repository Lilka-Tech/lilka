import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FireWebhookTriggerUseCase } from '../../domain/use-cases/fire-webhook-trigger.use-case';

type WebhookRouteRequest = {
  // biome-ignore lint/style/useNamingConvention: Fastify route generics require this key.
  Params: { slug: string };
  // biome-ignore lint/style/useNamingConvention: Fastify route generics require this key.
  Querystring: { secret?: string };
};

@Injectable()
export class WebhookRouteAdapter implements OnModuleInit {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly fireWebhookTriggerUseCase: FireWebhookTriggerUseCase,
    @InjectPinoLogger(WebhookRouteAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit() {
    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();

    fastify.post<WebhookRouteRequest>('/webhook/triggers/:slug', async (request: FastifyRequest<WebhookRouteRequest>, reply: FastifyReply) => {
      this.logger.info('WebhookRouteAdapter: incoming webhook trigger request');
      const { slug } = request.params;
      const body = request.body;
      const querySecret = request.query.secret;
      const headerSecret = request.headers['x-lilka-webhook-secret'] as string | undefined;
      const result = await this.fireWebhookTriggerUseCase.execute(slug, this.bodyWithoutSecret(body), headerSecret ?? querySecret ?? this.secretFromBody(body));
      return reply.send(result);
    });
  }

  private secretFromBody(body: unknown): string | undefined {
    if (typeof body === 'object' && body !== null && 'secret' in body && typeof (body as Record<string, unknown>).secret === 'string') {
      return (body as Record<string, unknown>).secret as string;
    }
    return undefined;
  }

  private bodyWithoutSecret(body: unknown): unknown {
    if (typeof body !== 'object' || body === null || !('secret' in body)) return body;
    const { secret: _secret, ...rest } = body as Record<string, unknown>;
    return rest;
  }
}
