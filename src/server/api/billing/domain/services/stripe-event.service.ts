import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentProviderContract } from '../contracts/payment-provider.contract';
import type { BillingEventEntity } from '../entities/billing-event.entity';
import type { SubscriptionStatus } from '../entities/billing-subscription.entity';
import { BillingRepository } from '../repositories/billing.repository';
import { planCodeForStripePrice } from './stripe-price-plan';

const MAX_EVENT_ATTEMPTS = 5;

@Injectable()
export class StripeEventService {
  constructor(
    private payments: PaymentProviderContract,
    private billing: BillingRepository,
  ) {}

  async receive(rawBody: string, signature: string) {
    const payload = await this.payments.verifyWebhook(rawBody, signature);
    const parsed = this.parse(payload);
    const result = await this.billing.recordProviderEvent({
      id: parsed.id,
      type: parsed.type,
      tenantId: parsed.tenantId,
      createdAt: parsed.createdAt,
      payload,
    });
    if (result === 'duplicate') {
      const existing = await this.billing.findProviderEvent(parsed.id);
      if (!existing || existing.status === 'processed') return { duplicate: true };
      await this.process(existing);
      return { duplicate: true };
    }
    const event = await this.billing.findProviderEvent(parsed.id);
    if (!event) throw new Error('Stripe event was not persisted');
    await this.process(event);
    return { duplicate: false };
  }

  async replay(tenantId: string, providerEventId: string) {
    const event = await this.billing.findProviderEvent(providerEventId);
    if (!event) throw new NotFoundException('Billing event not found');
    if (event.tenantId !== tenantId) throw new ForbiddenException('Billing event belongs to another tenant');
    await this.process(event);
    return { success: true as const };
  }

  async reconcile(limit = 100) {
    const events = await this.billing.listRetryableProviderEvents(limit);
    let processed = 0;
    let deadLettered = 0;
    for (const event of events) {
      if (event.attempts >= MAX_EVENT_ATTEMPTS) {
        await this.billing.markProviderEvent(event.providerEventId, 'dead_letter', event.error ?? 'Retry limit reached');
        deadLettered += 1;
        continue;
      }
      try {
        await this.process(event);
        processed += 1;
      } catch {
        /* failure is persisted by process */
      }
    }
    return { scanned: events.length, processed, deadLettered };
  }

  private async process(event: BillingEventEntity) {
    try {
      const parsed = this.parse(event.payload);
      if (parsed.type.startsWith('customer.subscription.')) {
        // Stripe's dashboard/CLI fixtures and subscriptions created outside Lilka do
        // not carry our tenant binding. They are valid signed events, but they do
        // not belong to this control plane and must not be retried forever.
        if (!parsed.tenantId) {
          await this.billing.markProviderEvent(event.providerEventId, 'processed');
          return;
        }
        await this.billing.upsertProviderSubscription({
          tenantId: parsed.tenantId,
          providerSubscriptionId: String(parsed.object.id),
          planCode: planCodeForStripePrice(String((parsed.object.items as { data?: Array<{ price?: { id?: string } }> })?.data?.[0]?.price?.id ?? '')),
          quantity: Number((parsed.object.items as { data?: Array<{ quantity?: number }> })?.data?.[0]?.quantity ?? 1),
          status: this.mapStatus(String(parsed.object.status)),
          providerCreatedAt: parsed.createdAt,
          periodEnd: parsed.object.current_period_end ? new Date(Number(parsed.object.current_period_end) * 1000) : null,
        });
      }
      await this.billing.markProviderEvent(event.providerEventId, 'processed');
    } catch (error) {
      await this.billing.markProviderEvent(event.providerEventId, 'failed', (error as Error).message);
      throw error;
    }
  }

  private parse(event: Record<string, unknown>) {
    const object = ((event.data as Record<string, unknown>)?.object ?? {}) as Record<string, unknown>;
    const metadata = (object.metadata ?? {}) as Record<string, unknown>;
    return {
      id: String(event.id),
      type: String(event.type),
      createdAt: new Date(Number(event.created) * 1000),
      object,
      tenantId: typeof metadata.tenant_id === 'string' ? metadata.tenant_id : null,
    };
  }

  private mapStatus(value: string): SubscriptionStatus {
    if (value === 'active' || value === 'trialing' || value === 'past_due' || value === 'canceled') return value;
    return 'past_due';
  }
}
