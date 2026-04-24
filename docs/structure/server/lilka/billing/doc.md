# billing

## Dependencies
- `user-profile` — reads and updates the singleton profile plan/subscription state
- `shared/infrastructure/env` — reads Stripe keys, price ids, and return URLs

## Dependents
- `client/lilka/overlays/SettingsOverlay` consumes `billingRouter`
- Stripe calls `POST /webhook/stripe`

## Contracts Exposed
None.

## Contracts Consumed
- `BillingProviderContract` is module-local and implemented by `StripeBillingAdapter`

## Dependency Diagram

```mermaid
graph LR
  SettingsOverlay -->|createCheckoutSession/cancelSubscription| BillingRouter
  Stripe -->|POST /webhook/stripe| StripeWebhookController
  BillingRouter --> CreateCheckoutSessionUseCase
  BillingRouter --> CancelSubscriptionUseCase
  StripeWebhookController --> HandleStripeWebhookUseCase
  CreateCheckoutSessionUseCase --> BillingProviderContract
  CancelSubscriptionUseCase --> BillingProviderContract
  HandleStripeWebhookUseCase --> BillingProviderContract
  BillingProviderContract -.implemented by.-> StripeBillingAdapter
  HandleStripeWebhookUseCase --> UserProfileRepository
  CreateCheckoutSessionUseCase --> GetOrCreateUserProfileUseCase
```
