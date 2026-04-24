# billing

## Purpose
Connect Lilka plans to real subscription checkout, cancellation, and Stripe webhook state.

## Responsibilities
- Start hosted checkout for paid plans
- Cancel an active subscription at period end
- Keep the local user profile plan aligned with Stripe subscription events
- Expose billing actions to the Settings overlay

## Domain Rules
- `free` is the local fallback plan and does not create a Stripe session
- `pro` and `team` require configured Stripe price ids
- Cancelled subscriptions keep the paid plan until the paid period ends
- Webhook events are accepted only with a valid Stripe signature

## User Stories
- "As a user I upgrade from free to a paid plan without leaving the app flow."
- "As a user I cancel my subscription and keep access through the paid period."
