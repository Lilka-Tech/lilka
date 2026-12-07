import { Body, Controller, Headers, HttpCode, Param, Post, UnauthorizedException, UnsupportedMediaTypeException } from '@nestjs/common';
import { WebhookEndpointService } from '../domain/services/webhook-endpoint.service';

@Controller('v1/hooks')
export class WebhookIngressController {
  constructor(private readonly webhooks: WebhookEndpointService) {}

  @Post(':publicId')
  @HttpCode(202)
  async ingest(
    @Param('publicId') publicId: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('content-type') contentType: string | undefined,
    @Headers('x-event-id') eventId: string | undefined,
    @Body() payload: Record<string, unknown>,
  ) {
    if (!contentType?.toLowerCase().startsWith('application/json')) throw new UnsupportedMediaTypeException('Webhook content type must be application/json');
    const secret = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
    if (!secret) throw new UnauthorizedException('Bearer webhook credential is required');
    return this.webhooks.ingest(publicId, secret, payload, eventId);
  }
}
