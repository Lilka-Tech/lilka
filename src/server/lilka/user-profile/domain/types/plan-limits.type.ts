import type { UserPlan } from '../entities/user-profile.entity';

/**
 * Plan limits enforced by the UI / metering. Stripe billing integration
 * (checkout + webhook) is a separate epic; these constants are the
 * authoritative source until then.
 */
export interface PlanLimits {
  executionsPerMonth: number;
  tokensPerMonth: number;
  costUsdPerMonth: number;
}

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
