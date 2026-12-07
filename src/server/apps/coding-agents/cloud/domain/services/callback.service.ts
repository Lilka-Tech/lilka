import { Injectable } from '@nestjs/common';
import { EgressPolicyService } from './egress-policy.service';
import { WebhookSecurityService } from './webhook-security.service';

export interface RunCallbackPayload {
  version: 1;
  runId: string;
  deliveryId: string;
  status: 'completed' | 'failed' | 'cancelled';
  correlationId: string;
  result?: unknown;
}

@Injectable()
export class CallbackService {
  constructor(
    private readonly egress: EgressPolicyService,
    private readonly security: WebhookSecurityService,
  ) {}

  async deliver(url: string, allowedDomains: string[], secret: string, payload: RunCallbackPayload): Promise<Response> {
    const destination = await this.egress.assertAllowed(url, allowedDomains);
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000);
    return fetch(destination, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        'x-lilka-timestamp': String(timestamp),
        'x-lilka-signature': this.security.sign(secret, timestamp, body),
        'x-lilka-correlation-id': payload.correlationId,
      },
      body,
      signal: AbortSignal.timeout(Number(process.env.CLOUD_CALLBACK_TIMEOUT_MS ?? 10_000)),
    });
  }
}
