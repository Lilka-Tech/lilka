import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

@Injectable()
export class EnvAdapter {
  constructor(private readonly configService: ConfigService) {}

  get httpPort(): number {
    return this.configService.getOrThrow<number>('PORT');
  }

  get openVsxBaseUrl(): string {
    return this.configService.getOrThrow<string>('OPEN_VSX_BASE_URL');
  }

  get skillsShBaseUrl(): string {
    return this.configService.getOrThrow<string>('SKILLS_SH_BASE_URL');
  }

  get huggingFaceCatalogBaseUrl(): string {
    return this.configService.getOrThrow<string>('HUGGINGFACE_CATALOG_BASE_URL');
  }

  get huggingFaceHubBaseUrl(): string {
    return this.configService.getOrThrow<string>('HUGGINGFACE_HUB_BASE_URL');
  }

  get skillRegistryBaseUrl(): string {
    return this.configService.getOrThrow<string>('SKILLREGISTRY_BASE_URL');
  }

  get skillRegistrySiteUrl(): string {
    return this.skillRegistryBaseUrl.replace(/\/api\/?$/, '');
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

  get lilkaAiHistoryMaxMessages(): number {
    return this.configService.getOrThrow<number>('LILKA_AI_HISTORY_MAX_MESSAGES');
  }

  get lilkaAiHistoryContextReserveTokens(): number {
    return this.configService.getOrThrow<number>('LILKA_AI_HISTORY_CONTEXT_RESERVE_TOKENS');
  }

  get browseSessionRefreshEnabled(): boolean {
    return this.configService.getOrThrow<boolean>('LILKA_BROWSE_SESSION_REFRESH_ENABLED');
  }

  get browseSessionRefreshPollIntervalMs(): number {
    return this.configService.getOrThrow<number>('LILKA_BROWSE_SESSION_REFRESH_POLL_INTERVAL_MS');
  }
}
