import { z } from 'zod';
import type { UserProfileEntity } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { UserPlan } from '@/server/shared/enums/auth/user-plan.enum';

export const LinkProfileInputSchema = z.object({
  auth0Id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  avatarUrl: z.string().url().nullable(),
});

export const MutationLinkProfileInput = LinkProfileInputSchema;

export const UserProfileResponseSchema = z.object({
  id: z.string(),
  auth0Id: z.string().nullable(),
  email: z.string().nullable(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  isLinked: z.boolean(),
  plan: z.nativeEnum(UserPlan),
  stripeSubscriptionStatus: z.string().nullable().optional(),
  planCurrentPeriodEnd: z.coerce.date().nullable().optional(),
});

export const PlanQuotaResponseSchema = z.object({
  plan: z.nativeEnum(UserPlan),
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

export type LinkProfileInput = z.infer<typeof LinkProfileInputSchema>;
export type UserProfileResponse = z.infer<typeof UserProfileResponseSchema>;

export function toUserProfileResponse(entity: UserProfileEntity): UserProfileResponse {
  return {
    id: entity.id,
    auth0Id: entity.auth0Id,
    email: entity.email,
    name: entity.name,
    avatarUrl: entity.avatarUrl,
    isLinked: entity.isLinked,
    plan: entity.plan ?? UserPlan.FREE,
    stripeSubscriptionStatus: entity.stripeSubscriptionStatus ?? null,
    planCurrentPeriodEnd: entity.planCurrentPeriodEnd ?? null,
  };
}
