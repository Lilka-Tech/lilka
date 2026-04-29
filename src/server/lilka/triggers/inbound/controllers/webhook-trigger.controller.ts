import { Body, Controller, Headers, Param, Post, Query } from '@nestjs/common';
import { FireWebhookTriggerUseCase } from '../../domain/use-cases/fire-webhook-trigger.use-case';

@Controller('/webhook/triggers')
export class WebhookTriggerController {
  constructor(private readonly fireWebhookTriggerUseCase: FireWebhookTriggerUseCase) {}

  @Post('/:slug')
  async handle(
    @Param('slug') slug: string,
    @Body() body: unknown,
    @Query('secret') querySecret?: string,
    @Headers('x-lilka-webhook-secret') headerSecret?: string,
  ) {
    return this.fireWebhookTriggerUseCase.execute(slug, bodyWithoutSecret(body), headerSecret ?? querySecret ?? secretFromBody(body));
  }
}

function secretFromBody(body: unknown): string | undefined {
  if (typeof body === 'object' && body !== null && 'secret' in body && typeof body.secret === 'string') return body.secret;
  return undefined;
}

function bodyWithoutSecret(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !('secret' in body)) return body;
  const { secret: _secret, ...rest } = body as Record<string, unknown>;
  return rest;
}
