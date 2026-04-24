# billing

## Stack
- **Stripe SDK** — hosted checkout sessions, subscription cancellation, webhook signature verification
- **Fastify raw body** — preserves webhook payload bytes for Stripe verification
- Standard Lilka stack otherwise: NestJS, TypeORM, Zod, nestjs-trpc

## Environment Variables
- `STRIPE_SECRET_KEY` — Stripe API secret key
- `STRIPE_WEBHOOK_SECRET` — signing secret for `POST /webhook/stripe`
- `STRIPE_PRICE_PRO` — Stripe recurring price id for the Pro plan
- `STRIPE_PRICE_TEAM` — Stripe recurring price id for the Team plan
- `BILLING_SUCCESS_URL` — redirect after successful checkout
- `BILLING_CANCEL_URL` — redirect after abandoned checkout

## External Integrations
- Stripe Checkout
- Stripe Subscriptions
- Stripe Webhooks

## Ports Used
None from `shared/ports`; Stripe is isolated behind the module-local `BillingProviderContract`.
