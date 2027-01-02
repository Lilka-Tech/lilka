import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  UsageSubscriptionBillingPeriod,
  UsageSubscriptionEntity,
  UsageSubscriptionPlanTier,
  UsageSubscriptionQuotaLimitType,
  UsageSubscriptionQuotaWindow,
} from '../entities/usage-subscription.entity';
import { type ProviderSuggestionRow, UsageStoreRepository } from '../repositories/usage-store.repository';
import { findSubscriptionPresetById, SUBSCRIPTION_PLAN_PRESETS, type SubscriptionPlanPreset } from '../services/subscription-presets.catalog';

export type UsageSubscriptionView = {
  id: string;
  name: string;
  providerKey: string;
  planTier: UsageSubscriptionPlanTier;
  presetId: string | null;
  billingPeriod: UsageSubscriptionBillingPeriod;
  monthlyPriceUsd: number;
  companyFunded: boolean;
  seatMonthlyCostUsd: number | null;
  quotaLimitType: UsageSubscriptionQuotaLimitType;
  quotaLimitValue: number | null;
  quotaWindow: UsageSubscriptionQuotaWindow;
  renewalDayOfMonth: number | null;
  alertThresholdPct: number;
  linkedProviderId: string | null;
  linkedAcpProviderId: string | null;
  linkedOAuthConnectionId: string | null;
  externalSources: string[];
  liveQuotaEnabled: boolean;
  active: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type UsageSubscriptionSuggestion = {
  presetId: string | null;
  name: string;
  providerKey: string;
  planTier: UsageSubscriptionPlanTier;
  detectedFrom: 'oauth' | 'provider' | 'acp' | 'external_events';
  linkedProviderId: string | null;
  linkedAcpProviderId: string | null;
  linkedOAuthConnectionId: string | null;
  externalSources: string[];
  reason: string;
};

export type ListUsageSubscriptionsResult = {
  subscriptions: UsageSubscriptionView[];
  presets: readonly SubscriptionPlanPreset[];
  suggestions: UsageSubscriptionSuggestion[];
};

export type UpsertUsageSubscriptionInput = {
  id?: string;
  name?: string;
  providerKey?: string;
  planTier?: UsageSubscriptionPlanTier;
  presetId?: string | null;
  billingPeriod?: UsageSubscriptionBillingPeriod;
  monthlyPriceUsd?: number;
  companyFunded?: boolean;
  seatMonthlyCostUsd?: number | null;
  quotaLimitType?: UsageSubscriptionQuotaLimitType;
  quotaLimitValue?: number | null;
  quotaWindow?: UsageSubscriptionQuotaWindow;
  renewalDayOfMonth?: number | null;
  alertThresholdPct?: number;
  linkedProviderId?: string | null;
  linkedAcpProviderId?: string | null;
  linkedOAuthConnectionId?: string | null;
  externalSources?: string[] | null;
  liveQuotaEnabled?: boolean;
  active?: boolean;
  notes?: string | null;
  syncProviderBillingMode?: boolean;
};

const OAUTH_PRESET_MAP: ReadonlyArray<{ match: RegExp; presetId: string }> = [
  { match: /claude|anthropic/i, presetId: 'claude-pro' },
  { match: /openai|chatgpt|codex/i, presetId: 'chatgpt-plus' },
  { match: /copilot/i, presetId: 'copilot-pro' },
  { match: /antigravity|google|gemini/i, presetId: 'antigravity' },
  { match: /cursor/i, presetId: 'cursor-pro' },
  { match: /kiro/i, presetId: 'kiro-pro' },
];

const ENTERPRISE_PRESET_MAP: ReadonlyArray<{ match: RegExp; presetId: string }> = [
  { match: /claude|anthropic/i, presetId: 'claude-enterprise' },
  { match: /cursor/i, presetId: 'cursor-enterprise' },
  { match: /kiro/i, presetId: 'kiro-enterprise' },
  { match: /copilot/i, presetId: 'copilot-enterprise' },
  { match: /openai|chatgpt|codex/i, presetId: 'chatgpt-enterprise' },
  { match: /vertex/i, presetId: 'vertex-enterprise' },
  { match: /bedrock/i, presetId: 'bedrock-enterprise' },
  { match: /azure/i, presetId: 'azure-enterprise' },
];

const EXTERNAL_SOURCE_PRESET_MAP: Readonly<Record<string, string>> = {
  claude: 'claude-pro',
  cursor: 'cursor-pro',
  kiro: 'kiro-pro',
  antigravity: 'antigravity',
  codex: 'chatgpt-plus',
  opencode: 'opencode-go',
  'gemini-cli': 'google-ai-pro',
};

function toIsoDate(value: Date | unknown): string {
  return (value instanceof Date ? value : new Date()).toISOString();
}

function nullableField<T>(inputValue: T | null | undefined, fallbackValue: T | null | undefined): T | null {
  if (inputValue !== undefined) return inputValue;
  return fallbackValue ?? null;
}

function toSubscriptionView(entity: UsageSubscriptionEntity): UsageSubscriptionView {
  return {
    id: entity.id,
    name: entity.name,
    providerKey: entity.providerKey,
    planTier: entity.planTier,
    presetId: entity.presetId ?? null,
    billingPeriod: entity.billingPeriod,
    monthlyPriceUsd: entity.monthlyPriceUsd,
    companyFunded: entity.companyFunded,
    seatMonthlyCostUsd: entity.seatMonthlyCostUsd ?? null,
    quotaLimitType: entity.quotaLimitType,
    quotaLimitValue: entity.quotaLimitValue ?? null,
    quotaWindow: entity.quotaWindow,
    renewalDayOfMonth: entity.renewalDayOfMonth ?? null,
    alertThresholdPct: entity.alertThresholdPct,
    linkedProviderId: entity.linkedProviderId ?? null,
    linkedAcpProviderId: entity.linkedAcpProviderId ?? null,
    linkedOAuthConnectionId: entity.linkedOAuthConnectionId ?? null,
    externalSources: Array.isArray(entity.externalSources) ? entity.externalSources : [],
    liveQuotaEnabled: entity.liveQuotaEnabled,
    active: entity.active,
    notes: entity.notes ?? null,
    createdAt: toIsoDate(entity.createdAt),
    updatedAt: toIsoDate(entity.updatedAt),
  };
}

function matchPresetFromRules(text: string, rules: ReadonlyArray<{ match: RegExp; presetId: string }>): SubscriptionPlanPreset | null {
  for (const entry of rules) {
    if (entry.match.test(text)) return findSubscriptionPresetById(entry.presetId);
  }
  return null;
}

function normalizeProviderKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/-account$/, '');
}

function resolvePresetForProvider(row: ProviderSuggestionRow, providerKey: string): SubscriptionPlanPreset | null {
  if (row.billingMode === 'metered') {
    return SUBSCRIPTION_PLAN_PRESETS.find((item) => item.category === 'api_budget' && item.providerKey === providerKey) ?? null;
  }
  if (row.billingMode === 'enterprise') {
    const byKey = SUBSCRIPTION_PLAN_PRESETS.find((item) => item.category === 'enterprise' && item.providerKey === providerKey);
    return byKey ?? matchPresetFromRules(row.name, ENTERPRISE_PRESET_MAP);
  }
  return matchPresetFromRules(row.name, OAUTH_PRESET_MAP);
}

function resolveProviderPlanTier(billingMode: string | null): UsageSubscriptionPlanTier {
  if (billingMode === 'enterprise') return 'enterprise';
  if (billingMode === 'metered') return 'metered';
  return 'subscription';
}

function firstDefined<T>(values: ReadonlyArray<T | undefined>, fallback: T): T {
  for (const value of values) {
    if (value !== undefined) return value;
  }
  return fallback;
}

function resolveBillingFields(
  input: UpsertUsageSubscriptionInput,
  existing: UsageSubscriptionEntity | null,
  preset: SubscriptionPlanPreset | null,
): { planTier: UsageSubscriptionPlanTier; companyFunded: boolean; monthlyPriceUsd: number; seatMonthlyCostUsd: number | null } {
  const prev: Partial<UsageSubscriptionEntity> = existing ?? {};
  const tpl: Partial<SubscriptionPlanPreset> = preset ?? {};
  const rawCompanyFunded = firstDefined([input.companyFunded, prev.companyFunded, tpl.companyFunded], false);
  const fallbackTier: UsageSubscriptionPlanTier = rawCompanyFunded ? 'enterprise' : (tpl.planTier ?? 'subscription');
  const planTier = firstDefined([input.planTier, prev.planTier], fallbackTier);

  if (planTier === 'free' || planTier === 'metered') {
    return { planTier, companyFunded: false, monthlyPriceUsd: 0, seatMonthlyCostUsd: null };
  }

  const rawMonthlyPrice = firstDefined([input.monthlyPriceUsd, prev.monthlyPriceUsd, tpl.defaultMonthlyPriceUsd], 0);
  const safeMonthlyPrice = Number.isFinite(rawMonthlyPrice) ? Math.max(0, rawMonthlyPrice) : 0;
  const seatFallback = firstDefined<number | null>([prev.seatMonthlyCostUsd, tpl.defaultSeatMonthlyCostUsd], null);

  return {
    planTier,
    companyFunded: rawCompanyFunded,
    monthlyPriceUsd: rawCompanyFunded ? 0 : safeMonthlyPrice,
    seatMonthlyCostUsd: nullableField(input.seatMonthlyCostUsd, seatFallback),
  };
}

function resolveQuotaFields(input: UpsertUsageSubscriptionInput, existing: UsageSubscriptionEntity | null, preset: SubscriptionPlanPreset | null) {
  const quotaFallback = firstDefined<number | null>([existing?.quotaLimitValue, preset?.defaultQuotaLimitValue], null);
  const rawThreshold = firstDefined([input.alertThresholdPct, existing?.alertThresholdPct], 80);
  return {
    quotaLimitType: firstDefined([input.quotaLimitType, existing?.quotaLimitType, preset?.defaultQuotaLimitType], 'none'),
    quotaLimitValue: nullableField(input.quotaLimitValue, quotaFallback),
    quotaWindow: firstDefined([input.quotaWindow, existing?.quotaWindow, preset?.defaultQuotaWindow], 'monthly'),
    renewalDayOfMonth: nullableField(input.renewalDayOfMonth, existing?.renewalDayOfMonth),
    alertThresholdPct: Math.min(100, Math.max(1, Math.round(rawThreshold))),
  };
}

function resolveLinkAndToggleFields(input: UpsertUsageSubscriptionInput, existing: UsageSubscriptionEntity | null, preset: SubscriptionPlanPreset | null) {
  const prev: Partial<UsageSubscriptionEntity> = existing ?? {};
  const tpl: Partial<SubscriptionPlanPreset> = preset ?? {};
  const defaultSources = firstDefined<string[] | null>([prev.externalSources, tpl.defaultExternalSources], null);
  return {
    presetId: nullableField(input.presetId, prev.presetId),
    billingPeriod: firstDefined([input.billingPeriod, prev.billingPeriod, tpl.billingPeriod], 'monthly'),
    linkedProviderId: nullableField(input.linkedProviderId, prev.linkedProviderId),
    linkedAcpProviderId: nullableField(input.linkedAcpProviderId, prev.linkedAcpProviderId),
    linkedOAuthConnectionId: nullableField(input.linkedOAuthConnectionId, prev.linkedOAuthConnectionId),
    externalSources: nullableField(input.externalSources, defaultSources),
    liveQuotaEnabled: firstDefined([input.liveQuotaEnabled, prev.liveQuotaEnabled, tpl.supportsLiveQuota], false),
    active: firstDefined([input.active, prev.active], true),
    notes: nullableField(input.notes, prev.notes),
  };
}

function resolveSubscriptionIdentity(
  input: UpsertUsageSubscriptionInput,
  existing: UsageSubscriptionEntity | null,
  preset: SubscriptionPlanPreset | null,
): { name: string; providerKey: string } {
  const name = firstDefined([input.name, existing?.name, preset?.name], '').trim();
  const providerKey = normalizeProviderKey(firstDefined([input.providerKey, existing?.providerKey, preset?.providerKey], ''));
  if (!name || !providerKey) {
    throw new BadRequestException('Subscription name and providerKey are required');
  }
  return { name, providerKey };
}

@Injectable()
export class ManageUsageSubscriptionsUseCase {
  constructor(private readonly store: UsageStoreRepository) {}

  async list(): Promise<ListUsageSubscriptionsResult> {
    const entities = await this.store.listSubscriptions();
    const subscriptions = entities.map(toSubscriptionView);
    const suggestions = await this.detectSuggestions(subscriptions);

    return { subscriptions, presets: SUBSCRIPTION_PLAN_PRESETS, suggestions };
  }

  async upsert(input: UpsertUsageSubscriptionInput): Promise<UsageSubscriptionView> {
    const preset = findSubscriptionPresetById(input.presetId);
    const existing = input.id ? await this.store.findSubscriptionById(input.id) : null;
    if (input.id && !existing) {
      throw new NotFoundException(`Usage subscription ${input.id} not found`);
    }

    const identity = resolveSubscriptionIdentity(input, existing, preset);
    const billing = resolveBillingFields(input, existing, preset);
    const quota = resolveQuotaFields(input, existing, preset);
    const links = resolveLinkAndToggleFields(input, existing, preset);

    const saved = await this.store.saveSubscription({
      ...(existing ?? {}),
      ...identity,
      ...billing,
      ...quota,
      ...links,
    });

    if (input.syncProviderBillingMode !== false && saved.active && saved.linkedProviderId) {
      const effectiveBillingMode: UsageSubscriptionPlanTier = saved.companyFunded ? 'enterprise' : saved.planTier;
      await this.store.updateLinkedProviderBillingMode(saved.linkedProviderId, effectiveBillingMode);
    }

    return toSubscriptionView(saved);
  }

  async delete(id: string): Promise<{ success: boolean }> {
    const deleted = await this.store.deleteSubscription(id);
    if (!deleted) {
      throw new NotFoundException(`Usage subscription ${id} not found`);
    }
    return { success: true };
  }

  private async detectSuggestions(existing: readonly UsageSubscriptionView[]): Promise<UsageSubscriptionSuggestion[]> {
    const configuredProviders = new Set(existing.map((sub) => sub.providerKey.toLowerCase()));
    const configuredProviderIds = new Set(existing.map((sub) => sub.linkedProviderId).filter((id): id is string => Boolean(id)));
    const configuredAcpIds = new Set(existing.map((sub) => sub.linkedAcpProviderId).filter((id): id is string => Boolean(id)));
    const configuredOAuthIds = new Set(existing.map((sub) => sub.linkedOAuthConnectionId).filter((id): id is string => Boolean(id)));
    const configuredSources = new Set(existing.flatMap((sub) => sub.externalSources.map((src) => src.toLowerCase())));

    const suggestions: UsageSubscriptionSuggestion[] = [];
    const seenKeys = new Set<string>();
    const addSuggestion = (item: UsageSubscriptionSuggestion) => {
      const dedupKey = `${item.presetId ?? item.providerKey}:${item.linkedProviderId ?? ''}:${item.linkedAcpProviderId ?? ''}:${item.linkedOAuthConnectionId ?? ''}`;
      if (seenKeys.has(dedupKey)) return;
      if (!item.linkedOAuthConnectionId && configuredProviders.has(item.providerKey.toLowerCase())) return;
      seenKeys.add(dedupKey);
      suggestions.push(item);
    };

    await this.collectOAuthSuggestions(configuredOAuthIds, addSuggestion);
    await this.collectProviderSuggestions(configuredProviderIds, addSuggestion);
    await this.collectAcpSuggestions(configuredAcpIds, addSuggestion);
    await this.collectExternalEventSuggestions(configuredSources, addSuggestion);

    return suggestions;
  }

  private async collectOAuthSuggestions(configuredOAuthIds: ReadonlySet<string>, addSuggestion: (item: UsageSubscriptionSuggestion) => void): Promise<void> {
    const rows = await this.store.findConnectedOAuthRows();
    for (const row of rows) {
      if (row.id && configuredOAuthIds.has(row.id)) continue;
      const preset = matchPresetFromRules(row.providerName, OAUTH_PRESET_MAP);
      addSuggestion(buildOAuthSuggestion(row, preset));
    }
  }

  private async collectProviderSuggestions(
    configuredProviderIds: ReadonlySet<string>,
    addSuggestion: (item: UsageSubscriptionSuggestion) => void,
  ): Promise<void> {
    const rows = await this.store.findBillableProviderRows();
    for (const row of rows) {
      if (configuredProviderIds.has(row.id)) continue;
      addSuggestion(buildProviderSuggestion(row));
    }
  }

  private async collectAcpSuggestions(configuredAcpIds: ReadonlySet<string>, addSuggestion: (item: UsageSubscriptionSuggestion) => void): Promise<void> {
    const rows = await this.store.listAcpProviderRows();
    for (const row of rows) {
      if (configuredAcpIds.has(row.id)) continue;
      const combined = `${row.name} ${row.command ?? ''} ${row.registryId ?? ''}`;
      const preset = matchPresetFromRules(combined, OAUTH_PRESET_MAP);
      if (!preset) continue;
      addSuggestion({
        presetId: preset.id,
        name: preset.name,
        providerKey: preset.providerKey,
        planTier: preset.planTier,
        detectedFrom: 'acp',
        linkedProviderId: null,
        linkedAcpProviderId: row.id,
        linkedOAuthConnectionId: null,
        externalSources: preset.defaultExternalSources,
        reason: `Installed ACP agent (${row.name})`,
      });
    }
  }

  private async collectExternalEventSuggestions(
    configuredSources: ReadonlySet<string>,
    addSuggestion: (item: UsageSubscriptionSuggestion) => void,
  ): Promise<void> {
    const rows = await this.store.findExternalEventSourceCounts();
    for (const row of rows) {
      const source = row.source.toLowerCase();
      if (!source || configuredSources.has(source)) continue;
      const preset = findSubscriptionPresetById(EXTERNAL_SOURCE_PRESET_MAP[source]);
      if (!preset) continue;
      addSuggestion({
        presetId: preset.id,
        name: preset.name,
        providerKey: preset.providerKey,
        planTier: preset.planTier,
        detectedFrom: 'external_events',
        linkedProviderId: null,
        linkedAcpProviderId: null,
        linkedOAuthConnectionId: null,
        externalSources: [source],
        reason: `Detected ${row.eventCount} synced ${source} usage events`,
      });
    }
  }
}

function buildOAuthSuggestion(
  row: { id?: string; providerName: string; label?: string | null; userEmail?: string | null },
  preset: SubscriptionPlanPreset | null,
): UsageSubscriptionSuggestion {
  const accountTag = row.label?.trim() || row.userEmail?.trim() || null;
  const base = {
    detectedFrom: 'oauth' as const,
    linkedProviderId: null,
    linkedAcpProviderId: null,
    linkedOAuthConnectionId: row.id ?? null,
    reason: accountTag ? `Connected OAuth account (${accountTag})` : `Connected OAuth account (${row.providerName})`,
  };
  if (preset) {
    return {
      ...base,
      presetId: preset.id,
      name: accountTag ? `${preset.name} (${accountTag})` : preset.name,
      providerKey: preset.providerKey,
      planTier: preset.planTier,
      externalSources: preset.defaultExternalSources,
    };
  }
  return {
    ...base,
    presetId: null,
    name: accountTag ? `${row.providerName} (${accountTag})` : `${row.providerName} Subscription`,
    providerKey: normalizeProviderKey(row.providerName),
    planTier: 'subscription',
    externalSources: [],
  };
}

function buildProviderSuggestion(row: ProviderSuggestionRow): UsageSubscriptionSuggestion {
  const providerKey = normalizeProviderKey(row.name);
  const preset = resolvePresetForProvider(row, providerKey);
  return {
    presetId: preset?.id ?? null,
    name: preset?.name ?? `${row.name} Plan`,
    providerKey,
    planTier: resolveProviderPlanTier(row.billingMode),
    detectedFrom: 'provider',
    linkedProviderId: row.id,
    linkedAcpProviderId: null,
    linkedOAuthConnectionId: null,
    externalSources: preset?.defaultExternalSources ?? [],
    reason: `Configured ${row.billingMode ?? 'provider'} provider (${row.name})`,
  };
}
