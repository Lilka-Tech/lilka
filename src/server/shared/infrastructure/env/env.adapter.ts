import { Injectable } from '@nestjs/common';

@Injectable()
export class EnvAdapter {
  get httpPort(): number {
    return Number(process.env.PORT ?? 3000);
  }

  get marketplaceUrl(): string {
    return process.env.MARKETPLACE_API_URL ?? 'http://localhost:3001';
  }

  get openVsxBaseUrl(): string {
    return this.getOrDefault('OPEN_VSX_BASE_URL', 'https://open-vsx.org/api');
  }

  get isProduction(): boolean {
    return process.env.NODE_ENV === 'production';
  }

  get databaseUrl(): string {
    return process.env.DATABASE_URL ?? ':memory:';
  }

  get stripeSecretKey(): string {
    return this.get('STRIPE_SECRET_KEY');
  }

  get stripeWebhookSecret(): string {
    return this.get('STRIPE_WEBHOOK_SECRET');
  }

  get billingSuccessUrl(): string {
    return this.getOrDefault('BILLING_SUCCESS_URL', 'http://localhost:5173/settings?billing=success');
  }

  get billingCancelUrl(): string {
    return this.getOrDefault('BILLING_CANCEL_URL', 'http://localhost:5173/settings?billing=cancelled');
  }

  get<T = string>(key: string): T {
    const v = process.env[key as string] as T | undefined;
    if (v === undefined) {
      throw new Error(`Env variable ${key} not defined`);
    }
    return v;
  }

  getOrDefault<T = string>(key: string, defaultValue: T): T {
    return (process.env[key as string] as T | undefined) ?? defaultValue;
  }
}
