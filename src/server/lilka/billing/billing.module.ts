import { Module } from '@nestjs/common';
import { UserProfileModule } from '../user-profile/user-profile.module';
import { BillingProviderContract } from './domain/contracts/billing-provider.contract';
import { CancelSubscriptionUseCase } from './domain/use-cases/cancel-subscription.use-case';
import { CreateCheckoutSessionUseCase } from './domain/use-cases/create-checkout-session.use-case';
import { HandleStripeWebhookUseCase } from './domain/use-cases/handle-stripe-webhook.use-case';
import { StripeWebhookController } from './inbound/controllers/stripe-webhook.controller';
import { BillingRouter } from './inbound/routers/billing.router';
import { StripeBillingAdapter } from './outbound/adapters/stripe-billing.adapter';

@Module({
  imports: [UserProfileModule],
  controllers: [StripeWebhookController],
  providers: [
    BillingRouter,
    CreateCheckoutSessionUseCase,
    CancelSubscriptionUseCase,
    HandleStripeWebhookUseCase,
    StripeBillingAdapter,
    { provide: BillingProviderContract, useClass: StripeBillingAdapter },
  ],
})
export class BillingModule {}
