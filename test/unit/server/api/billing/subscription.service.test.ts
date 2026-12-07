import { afterEach, describe, expect, mock, test } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import type { PaymentProviderContract } from '@/server/api/billing/domain/contracts/payment-provider.contract';
import type { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import type { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { SubscriptionService } from '@/server/api/billing/domain/services/subscription.service';

const previousProPrice = process.env.STRIPE_TEAM_PRICE_ID;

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
    if (previousProPrice === undefined) delete process.env.STRIPE_TEAM_PRICE_ID;
    else process.env.STRIPE_TEAM_PRICE_ID = previousProPrice;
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
