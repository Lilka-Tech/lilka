import { z } from 'zod';
import type { UserPlan } from '@/server/shared/enums/auth/user-plan.enum';

export class UserProfileDtoHelper {
  static LinkProfileInputSchema = z.object({
    auth0Id: z.string().min(1),
    email: z.string().email(),
    name: z.string().min(1),
    avatarUrl: z.string().url().nullable(),
  });

  static MutationLinkProfileInput = UserProfileDtoHelper.LinkProfileInputSchema;
}

export const LinkProfileInputSchema = UserProfileDtoHelper.LinkProfileInputSchema;
export const MutationLinkProfileInput = UserProfileDtoHelper.MutationLinkProfileInput;

export type LinkProfileInput = z.infer<typeof UserProfileDtoHelper.LinkProfileInputSchema>;

export const PlanLimitsSchema = z.object({
  executionsPerMonth: z.number(),
  tokensPerMonth: z.number(),
  costUsdPerMonth: z.number(),
});
export type PlanLimits = z.infer<typeof PlanLimitsSchema>;

export const PLAN_LIMITS: Record<UserPlan, PlanLimits> = {
  free: {
    executionsPerMonth: 50,
    tokensPerMonth: 100_000,
    costUsdPerMonth: 5,
  },
  pro: {
    executionsPerMonth: 500,
    tokensPerMonth: 2_000_000,
    costUsdPerMonth: 50,
  },
  team: {
    executionsPerMonth: 2000,
    tokensPerMonth: 10_000_000,
    costUsdPerMonth: 200,
  },
};

export const TaskUsageRowSchema = z.object({
  tokensIn: z.number().nullable(),
  tokensOut: z.number().nullable(),
  costUsd: z.number().nullable(),
  status: z.string(),
});
export type TaskUsageRow = z.infer<typeof TaskUsageRowSchema>;
