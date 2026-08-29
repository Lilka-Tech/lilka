import { describe, expect, mock, test } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { StripeEventService } from '@/server/api/billing/domain/services/stripe-event.service';

function stripeEvent(id = 'evt_1', tenantId: string | null = 'tenant-a') {
  return {
    id,
    type: 'customer.subscription.updated',
    created: 1_700_000_000,
    data: { object: { id: 'sub_1', status: 'active', current_period_end: 1_700_100_000, metadata: tenantId ? { tenant_id: tenantId } : {} } },
  };
}

function stored(payload: Record<string, unknown>, status: 'pending' | 'failed' | 'processed' = 'pending', attempts = 0) {
  return { providerEventId: String(payload.id), payload, status, attempts, tenantId: 'tenant-a' };
}

describe('StripeEventService', () => {
  test('persists before applying and treats a processed duplicate as no-op', async () => {
    const payload = stripeEvent();
    const payments = { verifyWebhook: mock(async () => payload) };
    const billing = {
      recordProviderEvent: mock(async () => 'created'),
      findProviderEvent: mock(async () => stored(payload)),
      upsertProviderSubscription: mock(async () => {}),
      markProviderEvent: mock(async () => {}),
    };
    const service = new StripeEventService(payments as never, billing as never);
    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: false });
    expect(billing.upsertProviderSubscription).toHaveBeenCalledTimes(1);
    billing.recordProviderEvent.mockImplementation(async () => 'duplicate');
    billing.findProviderEvent.mockImplementation(async () => stored(payload, 'processed'));
    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: true });
    expect(billing.upsertProviderSubscription).toHaveBeenCalledTimes(1);
  });

  test('retries failed duplicate events instead of dropping them', async () => {
    const payload = stripeEvent();
    const billing = {
      recordProviderEvent: mock(async () => 'duplicate'),
      findProviderEvent: mock(async () => stored(payload, 'failed', 1)),
      upsertProviderSubscription: mock(async () => {}),
      markProviderEvent: mock(async () => {}),
    };
    const service = new StripeEventService({ verifyWebhook: mock(async () => payload) } as never, billing as never);
    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: true });
    expect(billing.upsertProviderSubscription).toHaveBeenCalledTimes(1);
  });

  test('acknowledges signed subscription fixtures that are not bound to a Lilka tenant', async () => {
    const payload = stripeEvent('evt_fixture', null);
    const billing = {
      recordProviderEvent: mock(async () => 'created'),
      findProviderEvent: mock(async () => stored(payload)),
      upsertProviderSubscription: mock(async () => {}),
      markProviderEvent: mock(async () => {}),
    };
    const service = new StripeEventService({ verifyWebhook: mock(async () => payload) } as never, billing as never);

    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: false });
    expect(billing.upsertProviderSubscription).not.toHaveBeenCalled();
    expect(billing.markProviderEvent).toHaveBeenCalledWith('evt_fixture', 'processed');
  });

  test('moves exhausted reconciliation events to dead letter', async () => {
    const payload = stripeEvent();
    const billing = { listRetryableProviderEvents: mock(async () => [stored(payload, 'failed', 5)]), markProviderEvent: mock(async () => {}) };
    const service = new StripeEventService({} as never, billing as never);
    expect(await service.reconcile()).toEqual({ scanned: 1, processed: 0, deadLettered: 1 });
    expect(billing.markProviderEvent).toHaveBeenCalledWith('evt_1', 'dead_letter', expect.any(String));
  });

  test('administrative replay cannot cross tenant boundary', async () => {
    const billing = { findProviderEvent: mock(async () => stored(stripeEvent())) };
    const service = new StripeEventService({} as never, billing as never);
    await expect(service.replay('tenant-b', 'evt_1')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
