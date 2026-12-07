import { z } from 'zod';
export const CheckoutInputSchema = z.object({
  planCode: z.enum(['team', 'enterprise']).optional(),
  quantity: z.number().int().min(1).max(10_000).optional(),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
});
export const PortalInputSchema = z.object({ returnUrl: z.string().url() });
export const UrlOutputSchema = z.object({ url: z.string().url() });
export const EntitlementOutputSchema = z.object({
  plan: z.string().optional(),
  capabilities: z.array(z.string()),
  limits: z.object({
    webhookEndpoints: z.number(),
    monthlyTriggers: z.number(),
    concurrentRuns: z.number(),
    monthlyComputeMs: z.number(),
    monthlyBudgetCents: z.number(),
  }),
});
export const UsageInputSchema = z.object({ from: z.coerce.date(), to: z.coerce.date() });
export const UsageOutputSchema = z.record(z.string(), z.number());
export const StripeWebhookInputSchema = z.object({ rawBody: z.string(), signature: z.string() });
export const StripeWebhookOutputSchema = z.object({ duplicate: z.boolean() });
export const ReplayBillingEventInputSchema = z.object({ providerEventId: z.string().min(1) });
export const SuccessOutputSchema = z.object({ success: z.literal(true) });
export const QuotaStatusOutputSchema = z.object({
  usage: z.record(z.string(), z.number()),
  limits: EntitlementOutputSchema.shape.limits,
  warnings: z.array(
    z.object({
      metric: z.enum(['compute_ms', 'cost_cents']),
      severity: z.enum(['warning', 'critical']),
      used: z.number(),
      limit: z.number(),
      percentage: z.number(),
    }),
  ),
  resetAt: z.date(),
});
