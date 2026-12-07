import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MarketplaceListingVersionEntity, MarketplaceOrderEntity } from '../entities/marketplace.entities';
import { MarketplaceService } from './marketplace.service';

@Injectable()
export class MarketplacePaymentProviderService {
  private readonly baseUrl = 'https://api.stripe.com/v1';

  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(MarketplaceService) private readonly marketplace: MarketplaceService,
  ) {}

  async checkout(input: { orderId: string; buyerTenantId: string; successUrl: string; cancelUrl: string }) {
    for (const value of [input.successUrl, input.cancelUrl]) {
      const url = new URL(value);
      if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new BadRequestException('Checkout return URLs must use HTTPS');
    }
    const orders = this.dataSource.getRepository(MarketplaceOrderEntity);
    const order = await orders.findOneBy({ id: input.orderId });
    if (!order) throw new NotFoundException('Marketplace order not found');
    if (order.buyerTenantId !== input.buyerTenantId) throw new ForbiddenException('Marketplace order belongs to another tenant');
    if (order.status !== 'pending') throw new BadRequestException(`Order cannot checkout from ${order.status}`);
    if (order.providerCheckoutId) {
      const existing = await this.get(`/checkout/sessions/${order.providerCheckoutId}`);
      return { id: order.providerCheckoutId, url: String(existing.url ?? '') };
    }
    const listing = await this.dataSource.getRepository(MarketplaceListingVersionEntity).findOneBy({ id: order.listingVersionId, status: 'published' });
    if (!listing) throw new NotFoundException('Published listing not found');
    const result = await this.post(
      '/checkout/sessions',
      {
        mode: 'payment',
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': listing.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(listing.priceMinor),
        'line_items[0][price_data][product_data][name]': `${listing.artifactRef}@${listing.version}`,
        'metadata[marketplace_order_id]': order.id,
        'metadata[buyer_tenant_id]': order.buyerTenantId,
        'payment_intent_data[metadata][marketplace_order_id]': order.id,
      },
      `marketplace-checkout:${order.id}`,
    );
    order.providerCheckoutId = String(result.id);
    await orders.save(order);
    return { id: order.providerCheckoutId, url: String(result.url) };
  }

  async receiveWebhook(rawBody: string, signature: string) {
    const event = this.verifyWebhook(rawBody, signature);
    const object = ((event.data as Record<string, unknown>)?.object ?? {}) as Record<string, unknown>;
    const metadata = (object.metadata ?? {}) as Record<string, unknown>;
    if (event.type === 'checkout.session.completed') {
      const orderId = String(metadata.marketplace_order_id ?? '');
      if (!orderId) return { ignored: true };
      const paymentId = String(object.payment_intent ?? object.id ?? event.id);
      return this.marketplace.confirmPayment({
        orderId,
        providerPaymentId: paymentId,
        providerCreatedAt: new Date(Number(event.created) * 1000),
      });
    }
    if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
      const paymentId = String(object.payment_intent ?? '');
      if (!paymentId) return { ignored: true };
      return this.marketplace.reversePayment(paymentId, event.type === 'charge.refunded' ? 'refund' : 'dispute');
    }
    return { ignored: true };
  }

  private verifyWebhook(rawBody: string, signature: string) {
    const parts = Object.fromEntries(signature.split(',').map((value) => value.split('=', 2)));
    const timestamp = parts.t;
    const supplied = parts.v1;
    if (!timestamp || !supplied || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) throw new UnauthorizedException('Invalid Stripe signature');
    const expected = createHmac('sha256', this.required('STRIPE_WEBHOOK_SECRET')).update(`${timestamp}.${rawBody}`).digest('hex');
    const left = Buffer.from(expected);
    const right = Buffer.from(supplied);
    if (left.length !== right.length || !timingSafeEqual(left, right)) throw new UnauthorizedException('Invalid Stripe signature');
    return JSON.parse(rawBody) as {
      id: string;
      type: string;
      created: number;
      data?: Record<string, unknown>;
    };
  }

  private async post(path: string, fields: Record<string, string>, idempotencyKey: string) {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.required('STRIPE_SECRET_KEY')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': idempotencyKey,
      },
      body: new URLSearchParams(fields),
    });
    const result = (await response.json()) as Record<string, unknown>;
    if (!response.ok) throw new Error(`Stripe request failed (${response.status})`);
    return result;
  }

  private async get(path: string) {
    const response = await fetch(`${this.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${this.required('STRIPE_SECRET_KEY')}`,
      },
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
