import { z } from 'zod';

export const BillingPlanSchema = z.enum(['pro', 'team']);
export type BillingPlan = z.infer<typeof BillingPlanSchema>;

export const MutationCreateCheckoutSessionInput = z.object({
  plan: BillingPlanSchema,
});

export const CreateCheckoutSessionResponse = z.object({
  url: z.string().url(),
});

export const CancelSubscriptionResponse = z.object({
  success: z.boolean(),
});

export type CreateCheckoutSessionInput = z.infer<typeof MutationCreateCheckoutSessionInput>;
