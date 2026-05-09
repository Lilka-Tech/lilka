import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

@Injectable()
export class EnvAdapter {
  constructor(private readonly configService: ConfigService) {}

  get httpPort(): number {
    return this.configService.getOrThrow<number>('PORT');
  }

  get marketplaceUrl(): string {
    return this.configService.getOrThrow<string>('MARKETPLACE_API_URL');
  }

  get openVsxBaseUrl(): string {
    return this.configService.getOrThrow<string>('OPEN_VSX_BASE_URL');
  }

  get isProduction(): boolean {
    return this.configService.getOrThrow<AppEnv>('NODE_ENV') === AppEnv.PRD;
  }

  get databaseUrl(): string {
    return this.configService.getOrThrow<string>('DATABASE_URL');
  }

  get stripeSecretKey(): string {
    return this.configService.getOrThrow<string>('STRIPE_SECRET_KEY');
  }

  get stripeWebhookSecret(): string {
    return this.configService.getOrThrow<string>('STRIPE_WEBHOOK_SECRET');
  }

  get billingSuccessUrl(): string {
    return this.configService.getOrThrow<string>('BILLING_SUCCESS_URL');
  }

  get billingCancelUrl(): string {
    return this.configService.getOrThrow<string>('BILLING_CANCEL_URL');
  }

  get authIssuer(): string {
    return this.configService.getOrThrow<string>('AUTH_ISSUER');
  }

  get authJwksUrl(): URL {
    return new URL(this.configService.getOrThrow<string>('AUTH_JWKS_URL'));
  }
}
