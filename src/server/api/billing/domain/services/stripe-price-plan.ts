/**
 * Maps a Stripe price to a plan code. Unknown prices fail closed to `free`:
 * a misconfigured webhook must never grant a paid plan.
 */
export function planCodeForStripePrice(priceId: string, env: NodeJS.ProcessEnv = process.env): string {
  if (!priceId) return 'free';
  if (priceId === env.STRIPE_TEAM_PRICE_ID) return 'team';
  if (priceId === env.STRIPE_ENTERPRISE_PRICE_ID) return 'enterprise';
  return 'free';
}
