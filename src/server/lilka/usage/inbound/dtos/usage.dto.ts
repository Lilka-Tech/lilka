import { z } from 'zod';
import { UsageBillingCategory } from '../../domain/enums/usage-billing-category.enum';
import { UsagePricingMethod } from '../../domain/enums/usage-pricing-method.enum';
import { LIVE_QUOTA_PROVIDERS } from '../../domain/enums/usage-source-kind.enum';

export const UsageBillingCategorySchema = z.enum(UsageBillingCategory);
export const UsagePricingMethodSchema = z.enum(UsagePricingMethod);
export const ExternalUsageSourceSchema = z.enum(['claude', 'cursor', 'kiro', 'antigravity', 'codex', 'opencode', 'kilo', 'gemini-cli', 'zed', 'free-auto']);
export const LiveQuotaProviderSchema = z.enum(LIVE_QUOTA_PROVIDERS);
export const UsageDateRangeSchema = z.enum(['today', '7d', '30d', '90d', 'month', 'all']);
export const UsageGranularitySchema = z.enum(['daily', 'weekly', 'monthly']);
export const UsageDashboardScopeSchema = z.enum(['all', 'lilka', 'other', 'project', 'unassigned']);

export const UsageSubscriptionPlanTierSchema = z.enum(['subscription', 'enterprise', 'metered', 'free']);
export const UsageSubscriptionBillingPeriodSchema = z.enum(['monthly', 'annual']);
export const UsageSubscriptionQuotaLimitTypeSchema = z.enum(['none', 'usd_equiv', 'tokens', 'credits', 'requests']);
export const UsageSubscriptionQuotaWindowSchema = z.enum(['daily', 'weekly', 'monthly', 'rolling_5h']);
export const UsageQuotaSnapshotStatusSchema = z.enum(['ok', 'stale', 'rate_limited', 'unavailable']);
export const UsageConfiguredQuotaStatusSchema = z.enum(['ok', 'warn', 'exceeded']);
export const UsageSyncRunStatusSchema = z.enum(['ok', 'skipped', 'error']);

function isValidYmdDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

const YmdDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidYmdDate, 'Invalid calendar date');

export const UsageOriginFilterSchema = z.enum(['all', 'lilka', 'external']);

export const QueryUsageDashboardInputSchema = z
  .object({
    range: UsageDateRangeSchema.optional(),
    from: YmdDateSchema.nullable().optional(),
    to: YmdDateSchema.nullable().optional(),
    granularity: UsageGranularitySchema.optional(),
    scope: UsageDashboardScopeSchema.optional(),
    projectId: z.string().trim().min(1).max(600).nullable().optional(),
    origin: UsageOriginFilterSchema.nullable().optional(),
    source: z.string().trim().min(1).max(64).nullable().optional(),
    provider: z.string().trim().min(1).max(120).nullable().optional(),
    billingCategory: UsageBillingCategorySchema.nullable().optional(),
  })
  .optional();

export const QueryUsageQuotasInputSchema = z
  .object({
    range: UsageDateRangeSchema.optional(),
    from: YmdDateSchema.nullable().optional(),
    to: YmdDateSchema.nullable().optional(),
    projectId: z.string().trim().min(1).max(600).nullable().optional(),
  })
  .optional();

export const QuotaWindowSnapshotSchema = z.object({
  group: z.string(),
  label: z.string(),
  shortLabel: z.string(),
  usedPercent: z.number(),
  remainingPercent: z.number(),
  usedValue: z.number().nullable().optional(),
  limitValue: z.number().nullable().optional(),
  unit: z.string().nullable().optional(),
  resetsAt: z.string().nullable(),
});

export const LiveQuotaCardSchema = z.object({
  provider: z.string(),
  subscriptionId: z.string().nullable(),
  subscriptionName: z.string().nullable(),
  planTier: UsageSubscriptionPlanTierSchema.nullable(),
  companyFunded: z.boolean(),
  status: UsageQuotaSnapshotStatusSchema,
  planLabel: z.string().nullable(),
  windows: z.array(QuotaWindowSnapshotSchema),
  errorCode: z.string().nullable(),
  errorDetail: z.string().nullable(),
  fetchedAtMs: z.number(),
  retryAfterMs: z.number().nullable(),
  projectSharePct: z.number().nullable(),
});

export const ConfiguredQuotaCardSchema = z.object({
  subscriptionId: z.string(),
  subscriptionName: z.string(),
  providerKey: z.string(),
  planTier: UsageSubscriptionPlanTierSchema,
  companyFunded: z.boolean(),
  quotaLimitType: z.enum(['usd_equiv', 'tokens', 'credits', 'requests']),
  quotaWindow: UsageSubscriptionQuotaWindowSchema,
  usedValue: z.number().nonnegative(),
  limitValue: z.number().positive(),
  unit: z.string(),
  usedPercent: z.number().nonnegative(),
  remainingPercent: z.number().min(0).max(100),
  alertThresholdPct: z.number().int().min(1).max(100),
  status: UsageConfiguredQuotaStatusSchema,
  resetsAt: z.string(),
  projectSharePct: z.number().nullable(),
});

export const SubscriptionSavingsRowSchema = z.object({
  subscriptionId: z.string(),
  name: z.string(),
  providerKey: z.string(),
  planTier: UsageSubscriptionPlanTierSchema,
  companyFunded: z.boolean(),
  apiEquivUsd: z.number().nonnegative(),
  personalPeriodCostUsd: z.number().nonnegative(),
  personalSavingsUsd: z.number(),
  personalRoiMultiplier: z.number().nullable(),
  corporateSeatPeriodCostUsd: z.number().nonnegative(),
  corporateNetValueUsd: z.number().nullable(),
  corporateRoiMultiplier: z.number().nullable(),
});

export const PeriodSavingsSummarySchema = z.object({
  rangeDays: z.number().int().positive(),
  totalApiEquivUsd: z.number().nonnegative(),
  meteredSpendUsd: z.number().nonnegative(),
  personalSubscriptionPeriodCostUsd: z.number().nonnegative(),
  totalPersonalOutOfPocketUsd: z.number().nonnegative(),
  personalSubscriptionApiEquivUsd: z.number().nonnegative(),
  enterpriseApiEquivUsd: z.number().nonnegative(),
  freeApiEquivUsd: z.number().nonnegative(),
  personalSavingsUsd: z.number(),
  personalRoiMultiplier: z.number().nullable(),
  overallRoiMultiplier: z.number().nullable(),
  corporateSeatPeriodCostUsd: z.number().nonnegative(),
  corporateNetValueUsd: z.number().nullable(),
  corporateRoiMultiplier: z.number().nullable(),
  bySubscription: z.array(SubscriptionSavingsRowSchema),
});

export const UsageQuotasResponseSchema = z.object({
  generatedAt: z.string(),
  liveQuotas: z.array(LiveQuotaCardSchema),
  configuredQuotas: z.array(ConfiguredQuotaCardSchema),
  savings: PeriodSavingsSummarySchema,
});

export const BillingCategoryNumberMapSchema = z.object({
  metered: z.number().nonnegative(),
  subscription: z.number().nonnegative(),
  enterprise: z.number().nonnegative(),
  free: z.number().nonnegative(),
  local: z.number().nonnegative(),
  unknown: z.number().nonnegative(),
});

export const UsageDashboardTotalsSchema = z.object({
  requests: z.number().int().nonnegative(),
  hookCalls: z.number().int().nonnegative(),
  unmeasuredCalls: z.number().int().nonnegative(),
  localCalls: z.number().int().nonnegative(),
  pricedCalls: z.number().int().nonnegative(),
  unpricedCalls: z.number().int().nonnegative(),
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheWriteTokens: z.number().nonnegative(),
  reasoningTokens: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
  providerCredits: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  exactApiEquivUsd: z.number().nonnegative(),
  estimatedApiEquivUsd: z.number().nonnegative(),
  meteredSpendUsd: z.number().nonnegative(),
  subscriptionApiEquivUsd: z.number().nonnegative(),
  enterpriseApiEquivUsd: z.number().nonnegative(),
  freeApiEquivUsd: z.number().nonnegative(),
  localApiEquivUsd: z.number().nonnegative(),
});

export const UsageTodaySummarySchema = z.object({
  day: z.string(),
  requests: z.number().int().nonnegative(),
  totalTokens: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  meteredSpendUsd: z.number().nonnegative(),
});

export const UsagePeriodComparisonSchema = z.object({
  fromDay: z.string(),
  toDay: z.string(),
  prevApiEquivUsd: z.number().nonnegative(),
  prevMeteredSpendUsd: z.number().nonnegative(),
  prevTotalTokens: z.number().nonnegative(),
  prevRequests: z.number().int().nonnegative(),
  apiEquivDeltaPct: z.number().nullable(),
  tokensDeltaPct: z.number().nullable(),
  requestsDeltaPct: z.number().nullable(),
});

export const UsageTimeSeriesBucketSchema = z.object({
  bucket: z.string(),
  requests: z.number().int().nonnegative(),
  totalTokens: z.number().nonnegative(),
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheTokens: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  meteredSpendUsd: z.number().nonnegative(),
  providerCredits: z.number().nonnegative(),
  byBillingCategoryUsd: BillingCategoryNumberMapSchema,
  byBillingCategoryTokens: BillingCategoryNumberMapSchema,
});

export const UsageProjectProviderChipSchema = z.object({
  providerKey: z.string(),
  providerName: z.string(),
  billingCategory: UsageBillingCategorySchema,
  requests: z.number().int().nonnegative(),
  totalTokens: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  directSpendUsd: z.number().nonnegative(),
  sharePct: z.number().min(0).max(100),
});

export const UsageProjectSummarySchema = z.object({
  projectId: z.string().nullable(),
  projectName: z.string(),
  projectKind: z.enum(['lilka', 'external', 'unassigned']),
  isHome: z.boolean(),
  requests: z.number().int().nonnegative(),
  totalTokens: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  directSpendUsd: z.number().nonnegative(),
  pricedCalls: z.number().int().nonnegative(),
  unpricedCalls: z.number().int().nonnegative(),
  modelCount: z.number().int().nonnegative(),
  providerBreakdown: z.array(UsageProjectProviderChipSchema),
});

export const UsageModelRowSchema = z.object({
  rawModel: z.string(),
  resolvedModel: z.string().nullable(),
  pricingMethod: UsagePricingMethodSchema,
  sources: z.array(z.string()),
  providers: z.array(z.string()),
  requests: z.number().int().nonnegative(),
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheTokens: z.number().nonnegative(),
  reasoningTokens: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  directSpendUsd: z.number().nonnegative(),
  promptPerMillion: z.number().nullable(),
  completionPerMillion: z.number().nullable(),
});

export const UsageProviderSummarySchema = z.object({
  providerKey: z.string(),
  providerId: z.string().nullable(),
  providerName: z.string(),
  sources: z.array(z.string()),
  billingCategory: UsageBillingCategorySchema,
  subscriptionId: z.string().nullable(),
  requests: z.number().int().nonnegative(),
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheWriteTokens: z.number().nonnegative(),
  reasoningTokens: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
  providerCredits: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  directSpendUsd: z.number().nonnegative(),
  pricedCalls: z.number().int().nonnegative(),
  unpricedCalls: z.number().int().nonnegative(),
  accuracyMode: z.enum(['exact', 'estimated', 'mixed']),
  lastEventAtMs: z.number().nullable(),
  models: z.array(UsageModelRowSchema),
});

export const UsageBillingCategorySummarySchema = z.object({
  category: UsageBillingCategorySchema,
  requests: z.number().int().nonnegative(),
  totalTokens: z.number().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
  directSpendUsd: z.number().nonnegative(),
});

export const AvailableUsageProviderOptionSchema = z.object({
  providerKey: z.string(),
  providerName: z.string(),
  billingCategory: UsageBillingCategorySchema,
  requests: z.number().int().nonnegative(),
  apiEquivUsd: z.number().nonnegative(),
});

export const UsageSyncRunViewSchema = z.object({
  source: z.string(),
  status: UsageSyncRunStatusSchema,
  eventsUpserted: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  errorCode: z.string().nullable(),
  errorDetail: z.string().nullable(),
  lastSyncAtMs: z.number(),
});

export const UsageDashboardMetaSchema = z.object({
  generatedAt: z.string(),
  timezone: z.string(),
  granularity: UsageGranularitySchema,
  range: UsageDateRangeSchema,
  fromDay: z.string().nullable(),
  toDay: z.string(),
  rangeDays: z.number().int().positive(),
  scope: UsageDashboardScopeSchema,
  selectedProjectId: z.string().nullable(),
  deduplicatedAcpEvents: z.number().int().nonnegative(),
  enrichedAcpCalls: z.number().int().nonnegative(),
  openRouterCatalog: z.object({
    modelCount: z.number().int().nonnegative(),
    fetchedAtMs: z.number().nullable(),
  }),
  syncRuns: z.array(UsageSyncRunViewSchema),
  externalSyncEnabled: z.boolean(),
  liveQuotasEnabled: z.boolean(),
});

export const UsageDashboardResponseSchema = z.object({
  totals: UsageDashboardTotalsSchema,
  savings: PeriodSavingsSummarySchema,
  today: UsageTodaySummarySchema,
  comparison: UsagePeriodComparisonSchema.nullable(),
  series: z.array(UsageTimeSeriesBucketSchema),
  projects: z.array(UsageProjectSummarySchema),
  providers: z.array(UsageProviderSummarySchema),
  models: z.array(UsageModelRowSchema),
  byBillingCategory: z.array(UsageBillingCategorySummarySchema),
  availableProviders: z.array(AvailableUsageProviderOptionSchema),
  quotas: z.object({
    liveQuotas: z.array(LiveQuotaCardSchema),
    configuredQuotas: z.array(ConfiguredQuotaCardSchema),
  }),
  meta: UsageDashboardMetaSchema,
});

export const UsageSubscriptionResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  providerKey: z.string(),
  planTier: UsageSubscriptionPlanTierSchema,
  presetId: z.string().nullable(),
  billingPeriod: UsageSubscriptionBillingPeriodSchema,
  monthlyPriceUsd: z.number().nonnegative(),
  companyFunded: z.boolean(),
  seatMonthlyCostUsd: z.number().nonnegative().nullable(),
  quotaLimitType: UsageSubscriptionQuotaLimitTypeSchema,
  quotaLimitValue: z.number().nonnegative().nullable(),
  quotaWindow: UsageSubscriptionQuotaWindowSchema,
  renewalDayOfMonth: z.number().int().min(1).max(31).nullable(),
  alertThresholdPct: z.number().int().min(1).max(100),
  linkedProviderId: z.string().nullable(),
  linkedAcpProviderId: z.string().nullable(),
  linkedOAuthConnectionId: z.string().nullable(),
  externalSources: z.array(z.string()),
  liveQuotaEnabled: z.boolean(),
  active: z.boolean(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const SubscriptionPlanPresetSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(['enterprise', 'personal_subscription', 'api_budget']),
  providerKey: z.string(),
  planTier: UsageSubscriptionPlanTierSchema,
  billingPeriod: UsageSubscriptionBillingPeriodSchema,
  defaultMonthlyPriceUsd: z.number().nonnegative(),
  companyFunded: z.boolean(),
  defaultSeatMonthlyCostUsd: z.number().nonnegative().nullable(),
  defaultQuotaLimitType: UsageSubscriptionQuotaLimitTypeSchema,
  defaultQuotaLimitValue: z.number().nonnegative().nullable(),
  defaultQuotaWindow: UsageSubscriptionQuotaWindowSchema,
  defaultExternalSources: z.array(z.string()),
  supportsLiveQuota: z.boolean(),
  liveQuotaProvider: z.string().nullable(),
  description: z.string(),
});

export const UsageSubscriptionSuggestionSchema = z.object({
  presetId: z.string().nullable(),
  name: z.string(),
  providerKey: z.string(),
  planTier: UsageSubscriptionPlanTierSchema,
  detectedFrom: z.enum(['oauth', 'provider', 'acp', 'external_events']),
  linkedProviderId: z.string().nullable(),
  linkedAcpProviderId: z.string().nullable(),
  linkedOAuthConnectionId: z.string().nullable(),
  externalSources: z.array(z.string()),
  reason: z.string(),
});

export const UsageSubscriptionListResponseSchema = z.object({
  subscriptions: z.array(UsageSubscriptionResponseSchema),
  presets: z.array(SubscriptionPlanPresetSchema),
  suggestions: z.array(UsageSubscriptionSuggestionSchema),
});

export const UpsertUsageSubscriptionInputSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  providerKey: z.string().trim().min(1).max(80).optional(),
  planTier: UsageSubscriptionPlanTierSchema.optional(),
  presetId: z.string().trim().min(1).max(80).nullable().optional(),
  billingPeriod: UsageSubscriptionBillingPeriodSchema.optional(),
  monthlyPriceUsd: z.number().nonnegative().max(1_000_000).optional(),
  companyFunded: z.boolean().optional(),
  seatMonthlyCostUsd: z.number().nonnegative().max(1_000_000).nullable().optional(),
  quotaLimitType: UsageSubscriptionQuotaLimitTypeSchema.optional(),
  quotaLimitValue: z.number().nonnegative().max(1e15).nullable().optional(),
  quotaWindow: UsageSubscriptionQuotaWindowSchema.optional(),
  renewalDayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  alertThresholdPct: z.number().int().min(1).max(100).optional(),
  linkedProviderId: z.string().trim().min(1).max(128).nullable().optional(),
  linkedAcpProviderId: z.string().trim().min(1).max(128).nullable().optional(),
  linkedOAuthConnectionId: z.string().trim().min(1).max(128).nullable().optional(),
  externalSources: z.array(z.string().trim().min(1).max(64)).max(20).nullable().optional(),
  liveQuotaEnabled: z.boolean().optional(),
  active: z.boolean().optional(),
  notes: z.string().max(2000).nullable().optional(),
  syncProviderBillingMode: z.boolean().optional(),
});

export const DeleteUsageSubscriptionInputSchema = z.object({
  id: z.uuid(),
});

export const UsageSuccessResponseSchema = z.object({
  success: z.boolean(),
});

export const UsageModelAliasViewSchema = z.object({
  pattern: z.string(),
  targetModelId: z.string(),
  note: z.string().nullable(),
  isDefault: z.boolean(),
  updatedAtMs: z.number(),
});

export const UnpricedUsageModelRowSchema = z.object({
  source: z.string(),
  rawModel: z.string(),
  requests: z.number().int().nonnegative(),
  totalTokens: z.number().nonnegative(),
});

export const PaidModelOptionSchema = z.object({
  modelId: z.string(),
  name: z.string(),
  promptPerMillion: z.number().nonnegative(),
  completionPerMillion: z.number().nonnegative(),
});

export const UsageAliasListResponseSchema = z.object({
  aliases: z.array(UsageModelAliasViewSchema),
  unpricedModels: z.array(UnpricedUsageModelRowSchema),
  paidModels: z.array(PaidModelOptionSchema),
});

export const SetUsageAliasInputSchema = z.object({
  pattern: z.string().trim().min(1).max(200),
  targetModelId: z.string().trim().min(1).max(200),
  note: z.string().max(400).nullable().optional(),
});

export const SetUsageAliasResponseSchema = z.object({
  alias: UsageModelAliasViewSchema,
  repricedCount: z.number().int().nonnegative(),
});

export const DeleteUsageAliasInputSchema = z.object({
  pattern: z.string().trim().min(1).max(200),
});

export const DeleteUsageAliasResponseSchema = z.object({
  restoredDefault: z.boolean(),
  repricedCount: z.number().int().nonnegative(),
});

export const SyncUsageSourcesInputSchema = z
  .object({
    force: z.boolean().optional(),
    source: z.string().trim().min(1).max(64).nullable().optional(),
    quotasOnly: z.boolean().optional(),
    skipQuotas: z.boolean().optional(),
  })
  .optional();

export const SyncUsageSourcesResponseSchema = z.object({
  ok: z.boolean(),
  quotasOnly: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  pricing: z
    .object({
      status: z.enum(['cached', 'refreshed', 'stale', 'error']),
      count: z.number().int().nonnegative(),
      fetchedAtMs: z.number().nullable(),
      error: z.string().nullable(),
    })
    .nullable(),
  repricedCount: z.number().int().nonnegative(),
  sources: z.array(
    z.object({
      source: z.string(),
      status: UsageSyncRunStatusSchema,
      eventsUpserted: z.number().int().nonnegative(),
      filesScanned: z.number().int().nonnegative(),
      durationMs: z.number().int().nonnegative(),
      errorCode: z.string().nullable(),
      errorDetail: z.string().nullable(),
    }),
  ),
  quotas: z.array(
    z.object({
      provider: z.string(),
      status: UsageQuotaSnapshotStatusSchema,
      planLabel: z.string().nullable(),
      windowsCount: z.number().int().nonnegative(),
      errorCode: z.string().nullable(),
      errorDetail: z.string().nullable(),
      fetchedAtMs: z.number(),
    }),
  ),
});

export const UsageCollectorSettingsResponseSchema = z.object({
  id: z.string(),
  externalSyncEnabled: z.boolean(),
  enabledSources: z.record(ExternalUsageSourceSchema, z.boolean()),
  liveQuotasEnabled: z.boolean(),
  enabledQuotaProbes: z.record(LiveQuotaProviderSchema, z.boolean()),
  timezone: z.string().nullable(),
  effectiveTimezone: z.string(),
  updatedAt: z.string(),
});

export const UpdateUsageCollectorSettingsInputSchema = z.object({
  externalSyncEnabled: z.boolean().optional(),
  enabledSources: z.partialRecord(ExternalUsageSourceSchema, z.boolean()).optional(),
  liveQuotasEnabled: z.boolean().optional(),
  enabledQuotaProbes: z.partialRecord(LiveQuotaProviderSchema, z.boolean()).optional(),
  timezone: z.string().trim().max(100).nullable().optional(),
});

export type QueryUsageDashboardDto = z.infer<typeof QueryUsageDashboardInputSchema>;
export type QueryUsageQuotasDto = z.infer<typeof QueryUsageQuotasInputSchema>;
export type UpsertUsageSubscriptionDto = z.infer<typeof UpsertUsageSubscriptionInputSchema>;
export type DeleteUsageSubscriptionDto = z.infer<typeof DeleteUsageSubscriptionInputSchema>;
export type SetUsageAliasDto = z.infer<typeof SetUsageAliasInputSchema>;
export type DeleteUsageAliasDto = z.infer<typeof DeleteUsageAliasInputSchema>;
export type SyncUsageSourcesDto = z.infer<typeof SyncUsageSourcesInputSchema>;
export type UpdateUsageCollectorSettingsDto = z.infer<typeof UpdateUsageCollectorSettingsInputSchema>;
