import { BadRequestException, Injectable } from '@nestjs/common';
import type { UsageExternalEventEntity } from '../entities/usage-external-event.entity';
import type { UsageModelAliasEntity } from '../entities/usage-model-alias.entity';
import type { UsageSubscriptionEntity } from '../entities/usage-subscription.entity';
import { UsageBillingCategory } from '../enums/usage-billing-category.enum';
import { UsagePricingMethod } from '../enums/usage-pricing-method.enum';
import { UsageSourceKind } from '../enums/usage-source-kind.enum';
import { type RawAcpProviderRow, UsageStoreRepository } from '../repositories/usage-store.repository';
import { DEFAULT_MODEL_ALIASES } from '../services/subscription-presets.catalog';
import { buildEnrichableLilkaCalls, type EnrichableLilkaCall } from '../services/usage-lilka-call.helper';
import { type PaidModelOption, type UsagePricingEngineInstance, UsagePricingEngineService } from '../services/usage-pricing-engine.service';

export type UsageModelAliasView = {
  pattern: string;
  targetModelId: string;
  note: string | null;
  isDefault: boolean;
  updatedAtMs: number;
};

export type UnpricedUsageModelRow = {
  source: string;
  rawModel: string;
  requests: number;
  totalTokens: number;
};

export type ListUsageAliasesResult = {
  aliases: UsageModelAliasView[];
  unpricedModels: UnpricedUsageModelRow[];
  paidModels: PaidModelOption[];
};

export type SetUsageAliasInput = {
  pattern: string;
  targetModelId: string;
  note?: string | null;
};

const REPRICE_BATCH_SIZE = 200;
const UNPRICED_LIST_LIMIT = 100;

function toAliasView(entity: UsageModelAliasEntity): UsageModelAliasView {
  return {
    pattern: entity.pattern,
    targetModelId: entity.targetModelId,
    note: entity.note ?? null,
    isDefault: entity.isDefault,
    updatedAtMs: entity.updatedAtMs,
  };
}

function mapBillingCategory(value: string | null | undefined): UsageBillingCategory {
  const normalized = (value ?? '').trim().toLowerCase();
  const valid = Object.values(UsageBillingCategory) as string[];
  return valid.includes(normalized) ? (normalized as UsageBillingCategory) : UsageBillingCategory.UNKNOWN;
}

function resolveCallBillingCategory(call: EnrichableLilkaCall, subscriptions: readonly UsageSubscriptionEntity[]): UsageBillingCategory {
  const matched = subscriptions.find(
    (sub) =>
      sub.active &&
      ((call.providerId && sub.linkedProviderId === call.providerId) ||
        (call.acpProviderId && sub.linkedAcpProviderId === call.acpProviderId) ||
        sub.providerKey.toLowerCase() === call.providerKey.toLowerCase()),
  );
  if (matched) return matched.companyFunded ? UsageBillingCategory.ENTERPRISE : mapBillingCategory(matched.planTier);
  return mapBillingCategory(call.billingMode);
}

function priceLilkaCallForUnpricedCheck(call: EnrichableLilkaCall, subscriptions: readonly UsageSubscriptionEntity[], engine: UsagePricingEngineInstance) {
  const billingCategory = resolveCallBillingCategory(call, subscriptions);
  const configuredPricing =
    call.pricePerMTokensIn != null && call.pricePerMTokensOut != null
      ? {
          pricePerMTokensIn: call.pricePerMTokensIn,
          pricePerMTokensOut: call.pricePerMTokensOut,
          pricePerMTokensCachedIn: call.pricePerMTokensCachedIn,
        }
      : null;

  return engine.priceEvent({
    source: UsageSourceKind.LILKA,
    rawModel: call.rawModel,
    openRouterId: call.openRouterId,
    billingCategory,
    recordedCostUsd: call.recordedCostUsd,
    configuredPricing,
    inputTokens: call.inputTokens,
    outputTokens: call.outputTokens,
    cacheReadTokens: call.cacheReadTokens,
    cacheWriteTokens: call.cacheWriteTokens,
    cacheWrite1hTokens: call.cacheWrite1hTokens,
    reasoningTokens: call.reasoningTokens,
    reasoningIncludedInOutput: true,
    cacheReadIncludedInInput: false,
  });
}

function mergeUnpricedRow(map: Map<string, UnpricedUsageModelRow>, source: string, rawModel: string, requests: number, totalTokens: number): void {
  const key = `${source}::${rawModel}`;
  const existing = map.get(key);
  if (existing) {
    existing.requests += requests;
    existing.totalTokens += totalTokens;
    return;
  }
  map.set(key, { source, rawModel, requests, totalTokens });
}

function applyRepricedValues(row: UsageExternalEventEntity, engine: UsagePricingEngineInstance): boolean {
  const priced = engine.priceEvent({
    source: row.source,
    rawModel: row.rawModel,
    billingCategory: (row.defaultBillingMode as UsageBillingCategory) || UsageBillingCategory.UNKNOWN,
    providerCostUsd: row.providerCostUsd ?? null,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cacheReadTokens: row.cacheReadTokens,
    cacheWriteTokens: row.cacheWriteTokens,
    cacheWrite1hTokens: row.cacheWrite1hTokens,
    reasoningTokens: row.reasoningTokens,
    reasoningIncludedInOutput: row.reasoningIncludedInOutput,
  });

  const resolvedChanged = (row.resolvedModel ?? null) !== priced.resolvedModel;
  const methodChanged = row.pricingMethod !== priced.pricingMethod;
  const usdChanged = Math.abs((row.apiEquivUsd ?? 0) - priced.apiEquivUsd) > 1e-9;
  if (!resolvedChanged && !methodChanged && !usdChanged) return false;

  row.resolvedModel = priced.resolvedModel;
  row.pricingMethod = priced.pricingMethod;
  row.apiEquivUsd = priced.apiEquivUsd;
  return true;
}

@Injectable()
export class ManageUsageAliasesUseCase {
  constructor(
    private readonly store: UsageStoreRepository,
    private readonly pricingEngine: UsagePricingEngineService,
  ) {}

  async ensureDefaultsSeeded(): Promise<void> {
    const existingPatterns = await this.store.listAliasPatterns();
    const existingLower = new Set(existingPatterns.map((pattern) => pattern.toLowerCase()));
    const nowMs = Date.now();
    const toInsert = DEFAULT_MODEL_ALIASES.filter((def) => !existingLower.has(def.pattern.toLowerCase())).map((def) => ({
      pattern: def.pattern,
      targetModelId: def.targetModelId,
      note: def.note,
      isDefault: true,
      updatedAtMs: nowMs,
    }));

    if (toInsert.length > 0) {
      await this.store.saveAliases(toInsert);
    }
  }

  async list(): Promise<ListUsageAliasesResult> {
    await this.ensureDefaultsSeeded();
    const [aliasRows, externalUnpriced, engine] = await Promise.all([
      this.store.listAliases(),
      this.store.listUnpricedExternalModels(UNPRICED_LIST_LIMIT),
      this.pricingEngine.loadEngine(this.store),
    ]);
    const lilkaUnpriced = await this.collectUnpricedLilkaModels(engine);

    const mergedMap = new Map<string, UnpricedUsageModelRow>();
    for (const row of externalUnpriced) {
      mergeUnpricedRow(mergedMap, row.source, row.rawModel, row.requests, row.totalTokens);
    }
    for (const row of lilkaUnpriced) {
      mergeUnpricedRow(mergedMap, row.source, row.rawModel, row.requests, row.totalTokens);
    }

    const unpricedModels = [...mergedMap.values()]
      .sort((left, right) => right.totalTokens - left.totalTokens || right.requests - left.requests)
      .slice(0, UNPRICED_LIST_LIMIT);

    return {
      aliases: aliasRows.map(toAliasView),
      unpricedModels,
      paidModels: engine.listPaidModels(),
    };
  }

  async set(input: SetUsageAliasInput): Promise<{ alias: UsageModelAliasView; repricedCount: number }> {
    await this.ensureDefaultsSeeded();
    const pattern = input.pattern.trim().toLowerCase();
    const targetModelId = input.targetModelId.trim();
    if (!pattern || !targetModelId) {
      throw new BadRequestException('Alias pattern and targetModelId are required');
    }

    await this.store.deleteAliasesByPatternInsensitive(pattern);
    const saved = await this.store.saveAlias({
      pattern,
      targetModelId,
      note: input.note?.trim() || null,
      isDefault: false,
      updatedAtMs: Date.now(),
    });

    const repricedCount = await this.repriceExternalEvents();
    return { alias: toAliasView(saved), repricedCount };
  }

  async delete(patternInput: string): Promise<{ restoredDefault: boolean; repricedCount: number }> {
    const pattern = patternInput.trim();
    if (!pattern) {
      throw new BadRequestException('Alias pattern is required');
    }

    await this.store.deleteAliasesByPatternInsensitive(pattern);
    const defaultSpec = DEFAULT_MODEL_ALIASES.find((item) => item.pattern.toLowerCase() === pattern.toLowerCase());

    if (defaultSpec) {
      await this.store.saveAlias({
        pattern: defaultSpec.pattern,
        targetModelId: defaultSpec.targetModelId,
        note: defaultSpec.note,
        isDefault: true,
        updatedAtMs: Date.now(),
      });
      const repricedCount = await this.repriceExternalEvents();
      return { restoredDefault: true, repricedCount };
    }

    const repricedCount = await this.repriceExternalEvents();
    return { restoredDefault: false, repricedCount };
  }

  async repriceExternalEvents(): Promise<number> {
    const [engine, rows] = await Promise.all([this.pricingEngine.loadEngine(this.store), this.store.listExternalEvents()]);
    if (rows.length === 0) return 0;

    const changed = rows.filter((row) => applyRepricedValues(row, engine));
    if (changed.length === 0) return 0;

    await this.store.saveExternalEventsBatch(changed, REPRICE_BATCH_SIZE);
    return changed.length;
  }

  private async collectUnpricedLilkaModels(engine: UsagePricingEngineInstance): Promise<UnpricedUsageModelRow[]> {
    const [rawRows, acpRows, subscriptions] = await Promise.all([
      this.store.listLilkaModelCallRows(),
      this.store.listAcpProviderRows(),
      this.store.listSubscriptions(),
    ]);
    if (rawRows.length === 0) return [];

    const acpById = new Map<string, RawAcpProviderRow>(acpRows.map((row) => [row.id, row]));
    const calls = buildEnrichableLilkaCalls(rawRows, acpById, 'UTC', Date.now());
    const unpricedMap = new Map<string, UnpricedUsageModelRow>();

    for (const call of calls) {
      if (call.hasGenericModel && !call.hasMeasuredTokens) continue;
      const priced = priceLilkaCallForUnpricedCheck(call, subscriptions, engine);
      if (priced.pricingMethod !== UsagePricingMethod.UNPRICED) continue;
      mergeUnpricedRow(unpricedMap, UsageSourceKind.LILKA, call.rawModel, 1, call.totalTokens);
    }

    return [...unpricedMap.values()];
  }
}
