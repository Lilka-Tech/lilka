export interface CheckoutRequest {
  tenantId: string;
  customerId?: string;
  customerEmail?: string;
  priceId: string;
  quantity: number;
  successUrl: string;
  cancelUrl: string;
}
export abstract class PaymentProviderContract {
  abstract createCustomer(tenantId: string, email?: string): Promise<string>;
  abstract createCheckout(input: CheckoutRequest): Promise<{ id: string; url: string }>;
  abstract createPortal(customerId: string, returnUrl: string): Promise<{ url: string }>;
  abstract verifyWebhook(rawBody: string, signature: string): Promise<Record<string, unknown>>;
  abstract reportMeterEvent(input: { identifier: string; eventName: string; customerId: string; value: number; occurredAt: Date }): Promise<string>;
}
