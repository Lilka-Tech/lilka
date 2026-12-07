import { afterEach, describe, expect, mock, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { MarketplacePaymentProviderService } from '@/server/marketplace/marketplace/domain/services/marketplace-payment-provider.service';

describe('MarketplacePaymentProviderService', () => {
  const previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
  afterEach(() => {
    if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
  });

  test('binds a signed checkout completion to the marketplace order', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const confirmPayment = mock(async (input: unknown) => ({ input }));
    const service = new MarketplacePaymentProviderService({} as never, { confirmPayment, reversePayment: mock() } as never);
    const body = JSON.stringify({
      id: 'evt_1',
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'cs_1',
          payment_intent: 'pi_1',
          metadata: { marketplace_order_id: 'order_1' },
        },
      },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', 'whsec_test').update(`${timestamp}.${body}`).digest('hex');
    await service.receiveWebhook(body, `t=${timestamp},v1=${signature}`);
    expect(confirmPayment).toHaveBeenCalledTimes(1);
    expect(confirmPayment.mock.calls[0]?.[0]).toMatchObject({
      orderId: 'order_1',
      providerPaymentId: 'pi_1',
    });
  });

  test('rejects an invalid Stripe signature before changing payment state', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const confirmPayment = mock();
    const service = new MarketplacePaymentProviderService({} as never, { confirmPayment, reversePayment: mock() } as never);
    const timestamp = Math.floor(Date.now() / 1000);
    expect(
      service.receiveWebhook(JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed' }), `t=${timestamp},v1=${'0'.repeat(64)}`),
    ).rejects.toThrow('Invalid Stripe signature');
    expect(confirmPayment).not.toHaveBeenCalled();
  });
});
