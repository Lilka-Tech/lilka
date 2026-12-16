import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { PaymentProviderContract } from '@/server/api/billing/domain/contracts/payment-provider.contract';
import type { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import type { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { SubscriptionService } from '@/server/api/billing/domain/services/subscription.service';
import { StripeHttpAdapter } from '@/server/api/billing/outbound/adapters/stripe-http.adapter';

type FetchCall = { url: string; init: RequestInit };

const originalFetch = globalThis.fetch;
const previousSecretKey = process.env.STRIPE_SECRET_KEY;
const previousWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const previousTeamPrice = process.env.STRIPE_TEAM_PRICE_ID;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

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
    const timestamp = Math.floor(Date.now() / 1000) - 600;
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

function customer(overrides: Partial<BillingCustomerEntity> = {}): BillingCustomerEntity {
  return {
    id: 'bc_1',
    tenantId: 'tenant-a',
    providerCustomerId: 'cus_existing',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as BillingCustomerEntity;
}

const checkoutInput = {
  tenantId: 'tenant-a',
  email: 'owner@example.com',
  successUrl: 'https://app.example.com/success',
  cancelUrl: 'https://app.example.com/cancel',
};

describe('SubscriptionService', () => {
  afterEach(() => {
    restoreEnv('STRIPE_TEAM_PRICE_ID', previousTeamPrice);
  });

  test('checkout creates a customer when none exists and passes the organization price id', async () => {
    process.env.STRIPE_TEAM_PRICE_ID = 'price_pro';
    const billing = {
      findCustomer: mock(async () => null),
      saveCustomer: mock(async () => customer({ providerCustomerId: 'cus_created' })),
    } as unknown as BillingRepository;
    const payments = {
      createCustomer: mock(async () => 'cus_created'),
      createCheckout: mock(async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/pay/cs_1' })),
    } as unknown as PaymentProviderContract;
    const service = new SubscriptionService(billing, payments);

    const result = await service.checkout(checkoutInput);

    expect(result).toEqual({ id: 'cs_1', url: 'https://checkout.stripe.com/pay/cs_1' });
    expect(payments.createCustomer as ReturnType<typeof mock>).toHaveBeenCalledWith('tenant-a', 'owner@example.com');
    expect(billing.saveCustomer as ReturnType<typeof mock>).toHaveBeenCalledTimes(1);
    expect(payments.createCheckout as ReturnType<typeof mock>).toHaveBeenCalledWith({
      ...checkoutInput,
      customerId: 'cus_created',
      priceId: 'price_pro',
      quantity: 1,
    });
  });

  test('checkout reuses an existing billing customer without creating a new one', async () => {
    process.env.STRIPE_TEAM_PRICE_ID = 'price_pro';
    const billing = {
      findCustomer: mock(async () => customer({ providerCustomerId: 'cus_existing' })),
      saveCustomer: mock(async () => customer()),
    } as unknown as BillingRepository;
    const payments = {
      createCustomer: mock(async () => 'cus_should_not_be_called'),
      createCheckout: mock(async () => ({ id: 'cs_2', url: 'https://checkout.stripe.com/pay/cs_2' })),
    } as unknown as PaymentProviderContract;
    const service = new SubscriptionService(billing, payments);

    await service.checkout(checkoutInput);

    expect(payments.createCustomer as ReturnType<typeof mock>).not.toHaveBeenCalled();
    expect(billing.saveCustomer as ReturnType<typeof mock>).not.toHaveBeenCalled();
    expect(payments.createCheckout as ReturnType<typeof mock>).toHaveBeenCalledWith({
      ...checkoutInput,
      customerId: 'cus_existing',
      priceId: 'price_pro',
      quantity: 1,
    });
  });

  test('checkout throws when STRIPE_TEAM_PRICE_ID is missing', async () => {
    delete process.env.STRIPE_TEAM_PRICE_ID;
    const billing = {
      findCustomer: mock(async () => customer()),
      saveCustomer: mock(async () => customer()),
    } as unknown as BillingRepository;
    const payments = {
      createCustomer: mock(async () => 'cus_x'),
      createCheckout: mock(async () => ({ id: 'cs_x', url: 'https://checkout.stripe.com/pay/cs_x' })),
    } as unknown as PaymentProviderContract;
    const service = new SubscriptionService(billing, payments);

    await expect(service.checkout(checkoutInput)).rejects.toThrow('STRIPE_TEAM_PRICE_ID is required');
  });

  test('portal returns a portal session for a tenant with a billing customer', async () => {
    const billing = {
      findCustomer: mock(async () => customer({ providerCustomerId: 'cus_existing' })),
    } as unknown as BillingRepository;
    const payments = {
      createPortal: mock(async () => ({ url: 'https://billing.stripe.com/session/bps_1' })),
    } as unknown as PaymentProviderContract;
    const service = new SubscriptionService(billing, payments);

    const result = await service.portal('tenant-a', 'https://app.example.com/settings');

    expect(result).toEqual({ url: 'https://billing.stripe.com/session/bps_1' });
    expect(payments.createPortal as ReturnType<typeof mock>).toHaveBeenCalledWith('cus_existing', 'https://app.example.com/settings');
  });

  test('portal throws BadRequestException when the tenant has no billing customer', async () => {
    const billing = {
      findCustomer: mock(async () => null),
    } as unknown as BillingRepository;
    const payments = {
      createPortal: mock(async () => ({ url: 'unused' })),
    } as unknown as PaymentProviderContract;
    const service = new SubscriptionService(billing, payments);

    await expect(service.portal('tenant-a', 'https://app.example.com/settings')).rejects.toBeInstanceOf(BadRequestException);
    expect(payments.createPortal as ReturnType<typeof mock>).not.toHaveBeenCalled();
  });

  test('portal throws when the customer record has a null provider customer id', async () => {
    const billing = {
      findCustomer: mock(async () => customer({ providerCustomerId: null })),
    } as unknown as BillingRepository;
    const payments = {
      createPortal: mock(async () => ({ url: 'unused' })),
    } as unknown as PaymentProviderContract;
    const service = new SubscriptionService(billing, payments);

    await expect(service.portal('tenant-a', 'https://app.example.com/settings')).rejects.toThrow('Tenant has no billing customer');
  });
});
