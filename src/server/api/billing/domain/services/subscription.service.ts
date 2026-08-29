import { BadRequestException, Injectable } from '@nestjs/common';
import { PaymentProviderContract } from '../contracts/payment-provider.contract';
import { BillingRepository } from '../repositories/billing.repository';
@Injectable()
export class SubscriptionService {
  constructor(
    private billing: BillingRepository,
    private payments: PaymentProviderContract,
  ) {}
  async checkout(input: { tenantId: string; email: string; successUrl: string; cancelUrl: string }) {
    let customer = await this.billing.findCustomer(input.tenantId);
    if (!customer) {
      const providerCustomerId = await this.payments.createCustomer(input.tenantId, input.email);
      customer = await this.billing.saveCustomer({ tenantId: input.tenantId, providerCustomerId });
    }
    return this.payments.createCheckout({ ...input, customerId: customer.providerCustomerId ?? undefined, priceId: this.required('STRIPE_PRO_PRICE_ID') });
  }
  async portal(tenantId: string, returnUrl: string) {
    const customer = await this.billing.findCustomer(tenantId);
    if (!customer?.providerCustomerId) throw new BadRequestException('Tenant has no billing customer');
    return this.payments.createPortal(customer.providerCustomerId, returnUrl);
  }
  private required(name: string) {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  }
}
