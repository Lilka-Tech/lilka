import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { type CheckoutRequest, PaymentProviderContract } from '../../domain/contracts/payment-provider.contract';

@Injectable()
export class StripeHttpAdapter extends PaymentProviderContract {
  private readonly baseUrl = 'https://api.stripe.com/v1';
  async createCustomer(tenantId: string, email?: string) {
    const result = await this.post('/customers', { ...(email ? { email } : {}), 'metadata[tenant_id]': tenantId }, `customer:${tenantId}`);
    return String(result.id);
  }
  async createCheckout(input: CheckoutRequest) {
    const result = await this.post(
      '/checkout/sessions',
      {
        mode: 'subscription',
        customer: input.customerId,
        customer_email: input.customerId ? undefined : input.customerEmail,
        'line_items[0][price]': input.priceId,
        'line_items[0][quantity]': String(Math.max(1, input.quantity || 1)),
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        'subscription_data[metadata][tenant_id]': input.tenantId,
        'metadata[tenant_id]': input.tenantId,
      },
      `checkout:${input.tenantId}:${crypto.randomUUID()}`,
    );
    return { id: String(result.id), url: String(result.url) };
  }
  async createPortal(customerId: string, returnUrl: string) {
    const result = await this.post('/billing_portal/sessions', { customer: customerId, return_url: returnUrl }, `portal:${customerId}:${crypto.randomUUID()}`);
    return { url: String(result.url) };
  }
  async verifyWebhook(rawBody: string, signature: string) {
    const secret = this.required('STRIPE_WEBHOOK_SECRET');
    const parts = Object.fromEntries(signature.split(',').map((value) => value.split('=', 2)));
    const timestamp = parts.t;
    const supplied = parts.v1;
    if (!timestamp || !supplied || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) throw new UnauthorizedException('Invalid Stripe signature');
    const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(supplied);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('Invalid Stripe signature');
    return JSON.parse(rawBody) as Record<string, unknown>;
  }
  async reportMeterEvent(input: { identifier: string; eventName: string; customerId: string; value: number; occurredAt: Date }) {
    const result = await this.post(
      '/billing/meter_events',
      {
        event_name: input.eventName,
        identifier: input.identifier,
        timestamp: String(Math.floor(input.occurredAt.getTime() / 1000)),
        'payload[stripe_customer_id]': input.customerId,
        'payload[value]': String(input.value),
      },
      `meter:${input.identifier}`,
    );
    return String(result.identifier ?? input.identifier);
  }
  private async post(path: string, fields: Record<string, string | undefined>, idempotencyKey: string) {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) body.set(key, value);
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.required('STRIPE_SECRET_KEY')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': idempotencyKey,
      },
      body,
    });
    const result = (await response.json()) as Record<string, unknown>;
    if (!response.ok) throw new Error(`Stripe request failed (${response.status})`);
    return result;
  }
  private required(name: string) {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  }
}
