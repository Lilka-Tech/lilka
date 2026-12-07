import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { StripeHttpAdapter } from '@/server/api/billing/outbound/adapters/stripe-http.adapter';

type FetchCall = { url: string; init: RequestInit };

const originalFetch = globalThis.fetch;
const previousSecretKey = process.env.STRIPE_SECRET_KEY;
const previousWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** Capture fetch calls and return a canned JSON response with the given status. */
function stubFetch(payload: Record<string, unknown>, status = 200) {
  const calls: FetchCall[] = [];
  const fetchMock = mock(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    } as unknown as Response;
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { calls, fetchMock };
}

/** Decode a captured URLSearchParams body into a plain object. */
function formFields(init: RequestInit): Record<string, string> {
  return Object.fromEntries((init.body as URLSearchParams).entries());
}

describe('StripeHttpAdapter', () => {
  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_123';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    restoreEnv('STRIPE_SECRET_KEY', previousSecretKey);
    restoreEnv('STRIPE_WEBHOOK_SECRET', previousWebhookSecret);
  });

  test('createCheckout posts subscription mode, line items, urls, and tenant metadata', async () => {
    const { calls } = stubFetch({ id: 'cs_test_1', url: 'https://checkout.stripe.com/pay/cs_test_1' });
    const adapter = new StripeHttpAdapter();

    const result = await adapter.createCheckout({
      tenantId: 'tenant-a',
      customerId: 'cus_1',
      priceId: 'price_pro',
      quantity: 3,
      successUrl: 'https://app.example.com/success',
      cancelUrl: 'https://app.example.com/cancel',
    });

    expect(result).toEqual({ id: 'cs_test_1', url: 'https://checkout.stripe.com/pay/cs_test_1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(calls[0]?.init.method).toBe('POST');

    const fields = formFields(calls[0]!.init);
    expect(fields).toMatchObject({
      mode: 'subscription',
      customer: 'cus_1',
      'line_items[0][price]': 'price_pro',
      'line_items[0][quantity]': '3',
      success_url: 'https://app.example.com/success',
      cancel_url: 'https://app.example.com/cancel',
      'subscription_data[metadata][tenant_id]': 'tenant-a',
      'metadata[tenant_id]': 'tenant-a',
    });
    // customer present => customer_email must be omitted from the encoded body.
    expect(fields.customer_email).toBeUndefined();
  });

  test('createCheckout uses customer_email when no customer id is provided', async () => {
    const { calls } = stubFetch({ id: 'cs_test_2', url: 'https://checkout.stripe.com/pay/cs_test_2' });
    const adapter = new StripeHttpAdapter();

    await adapter.createCheckout({
      tenantId: 'tenant-a',
      customerEmail: 'owner@example.com',
      priceId: 'price_pro',
      quantity: 3,
      successUrl: 'https://app.example.com/success',
      cancelUrl: 'https://app.example.com/cancel',
    });

    const fields = formFields(calls[0]!.init);
    expect(fields.customer).toBeUndefined();
    expect(fields.customer_email).toBe('owner@example.com');
  });

  test('createPortal posts customer and return url', async () => {
    const { calls } = stubFetch({ url: 'https://billing.stripe.com/session/bps_1' });
    const adapter = new StripeHttpAdapter();

    const result = await adapter.createPortal('cus_1', 'https://app.example.com/settings');

    expect(result).toEqual({ url: 'https://billing.stripe.com/session/bps_1' });
    expect(calls[0]?.url).toBe('https://api.stripe.com/v1/billing_portal/sessions');
    expect(formFields(calls[0]!.init)).toEqual({
      customer: 'cus_1',
      return_url: 'https://app.example.com/settings',
    });
  });

  test('createCustomer posts email and tenant metadata and returns the id', async () => {
    const { calls } = stubFetch({ id: 'cus_new' });
    const adapter = new StripeHttpAdapter();

    const id = await adapter.createCustomer('tenant-a', 'owner@example.com');

    expect(id).toBe('cus_new');
    expect(calls[0]?.url).toBe('https://api.stripe.com/v1/customers');
    expect(formFields(calls[0]!.init)).toEqual({
      email: 'owner@example.com',
      'metadata[tenant_id]': 'tenant-a',
    });
  });

  test('createCustomer omits email when not provided', async () => {
    const { calls } = stubFetch({ id: 'cus_new2' });
    const adapter = new StripeHttpAdapter();

    await adapter.createCustomer('tenant-a');

    const fields = formFields(calls[0]!.init);
    expect(fields.email).toBeUndefined();
    expect(fields['metadata[tenant_id]']).toBe('tenant-a');
  });

  test('sets Authorization and Idempotency-Key headers', async () => {
    const { calls } = stubFetch({ id: 'cs_test_3', url: 'https://checkout.stripe.com/pay/cs_test_3' });
    const adapter = new StripeHttpAdapter();

    await adapter.createCheckout({
      tenantId: 'tenant-a',
      customerId: 'cus_1',
      priceId: 'price_pro',
      quantity: 3,
      successUrl: 'https://app.example.com/success',
      cancelUrl: 'https://app.example.com/cancel',
    });

    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk_test_123');
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(headers['Idempotency-Key']).toContain('checkout:tenant-a:');
  });

  test('throws when Stripe responds with a non-2xx status', async () => {
    stubFetch({ error: { message: 'nope' } }, 402);
    const adapter = new StripeHttpAdapter();

    await expect(adapter.createPortal('cus_1', 'https://app.example.com/settings')).rejects.toThrow('Stripe request failed (402)');
  });

  test('throws when STRIPE_SECRET_KEY is missing', async () => {
    stubFetch({ id: 'cus_new' });
    delete process.env.STRIPE_SECRET_KEY;
    const adapter = new StripeHttpAdapter();

    await expect(adapter.createCustomer('tenant-a')).rejects.toThrow('STRIPE_SECRET_KEY is required');
  });

  test('verifyWebhook accepts a correctly HMAC-signed body', async () => {
    const adapter = new StripeHttpAdapter();
    const body = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated' });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', 'whsec_test').update(`${timestamp}.${body}`).digest('hex');

    const event = await adapter.verifyWebhook(body, `t=${timestamp},v1=${signature}`);

    expect(event).toEqual({ id: 'evt_1', type: 'customer.subscription.updated' });
  });

  test('verifyWebhook rejects a body signed with the wrong secret', async () => {
    const adapter = new StripeHttpAdapter();
    const body = JSON.stringify({ id: 'evt_bad' });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', 'wrong_secret').update(`${timestamp}.${body}`).digest('hex');

    await expect(adapter.verifyWebhook(body, `t=${timestamp},v1=${signature}`)).rejects.toThrow('Invalid Stripe signature');
  });

  test('verifyWebhook rejects an expired signature timestamp', async () => {
    const adapter = new StripeHttpAdapter();
    const body = JSON.stringify({ id: 'evt_old' });
    const timestamp = Math.floor(Date.now() / 1000) - 600; // outside the 300s window
    const signature = createHmac('sha256', 'whsec_test').update(`${timestamp}.${body}`).digest('hex');

    await expect(adapter.verifyWebhook(body, `t=${timestamp},v1=${signature}`)).rejects.toThrow('Invalid Stripe signature');
  });

  test('verifyWebhook throws when STRIPE_WEBHOOK_SECRET is missing', async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const adapter = new StripeHttpAdapter();
    const body = JSON.stringify({ id: 'evt_1' });
    const timestamp = Math.floor(Date.now() / 1000);

    await expect(adapter.verifyWebhook(body, `t=${timestamp},v1=deadbeef`)).rejects.toThrow('STRIPE_WEBHOOK_SECRET is required');
  });
});
