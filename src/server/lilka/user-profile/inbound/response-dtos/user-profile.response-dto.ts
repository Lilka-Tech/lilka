import { z } from 'zod';

const PlanEnum = z.enum(['free', 'pro', 'team']);

const UserProfileResponse = z.object({
  id: z.string(),
  auth0Id: z.string().nullable(),
  email: z.string().nullable(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  isLinked: z.boolean(),
  plan: PlanEnum,
  stripeSubscriptionStatus: z.string().nullable().optional(),
  planCurrentPeriodEnd: z.coerce.date().nullable().optional(),
});

const PlanQuotaResponse = z.object({
  plan: PlanEnum,
  limits: z.object({
    executionsPerMonth: z.number(),
    tokensPerMonth: z.number(),
    costUsdPerMonth: z.number(),
  }),
  usage: z.object({
    executions: z.number(),
    tokensTotal: z.number(),
    costUsdTotal: z.number(),
  }),
  percentages: z.object({
    executions: z.number(),
    tokens: z.number(),
    costUsd: z.number(),
  }),
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
});

export class UserProfileResponseDto {
  static readonly PlanEnum = PlanEnum;
  static readonly UserProfileResponse = UserProfileResponse;
  static readonly PlanQuotaResponse = PlanQuotaResponse;
  static readonly QueryProfileResponse = UserProfileResponse;
  static readonly QueryPlanQuotaResponse = PlanQuotaResponse;
  static readonly MutationLinkProfileResponse = UserProfileResponse;
  static readonly MutationUnlinkProfileResponse = UserProfileResponse;
}
