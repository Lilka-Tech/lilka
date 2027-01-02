import { Injectable } from '@nestjs/common';
import type { OpenRouterCatalogModel, OpenRouterPricingTierOverride } from '../contracts/usage-pricing-catalog.port';
import type { UsageOpenRouterModelEntity } from '../entities/usage-openrouter-model.entity';
import { UsageBillingCategory } from '../enums/usage-billing-category.enum';
import { UsagePricingMethod } from '../enums/usage-pricing-method.enum';
import type { UsageStoreRepository } from '../repositories/usage-store.repository';

export type ModelAliasEntry = {
  pattern: string;
  targetModelId: string;
  isDefault: boolean;
};

export type ConfiguredModelPricing = {
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
  pricePerMTokensCachedIn?: number | null;
};

export type UsageTokenPricingInput = {
  inputTokens?: number | null;
  outputTokens?: number | null;
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  cacheWrite1hTokens?: number | null;
  reasoningTokens?: number | null;
  reasoningIncludedInOutput?: boolean;
  cacheReadIncludedInInput?: boolean;
};

export type PriceUsageEventInput = UsageTokenPricingInput & {
  source: string;
  rawModel: string;
  openRouterId?: string | null;
  billingCategory?: UsageBillingCategory;
  providerCostUsd?: number | null;
  recordedCostUsd?: number | null;
  configuredPricing?: ConfiguredModelPricing | null;
};

export type ResolvedUsageModel = {
  model: OpenRouterCatalogModel | null;
  resolvedModel: string | null;
  pricingMethod: UsagePricingMethod;
};

export type PricedUsageResult = {
  resolvedModel: string | null;
  pricingMethod: UsagePricingMethod;
  apiEquivUsd: number;
};

export type ModelRateSummary = {
  modelId: string;
  name: string;
  promptPerMillion: number;
  completionPerMillion: number;
  cacheReadPerMillion: number;
  cacheWritePerMillion: number;
};

export type PaidModelOption = {
  modelId: string;
  name: string;
  promptPerMillion: number;
  completionPerMillion: number;
};

export interface UsagePricingEngineInstance {
  resolveModel(source: string, rawModel: string, providerCostUsd?: number | null, openRouterId?: string | null): ResolvedUsageModel;
  computeUsd(model: OpenRouterCatalogModel | null, tokens: UsageTokenPricingInput): number;
  priceEvent(event: PriceUsageEventInput): PricedUsageResult;
  getModelRateSummary(modelId: string | null | undefined): ModelRateSummary | null;
  listPaidModels(): PaidModelOption[];
}

type CatalogIndex = {
  paidById: Map<string, OpenRouterCatalogModel>;
  allById: Map<string, OpenRouterCatalogModel>;
  paidIds: string[];
  userAliases: Map<string, string>;
  defaultAliases: Map<string, string>;
};

type EffectiveTokenRates = {
  promptRate: number;
  completionRate: number;
  cacheReadRate: number;
  cacheWriteRate: number;
  cacheWrite1hRate: number;
  reasoningRate: number;
};

const EXCLUDED_PAID_SUFFIXES = [':batch', ':tee', ':nitro', ':floor'];

const VENDOR_PREFIX_RULES: ReadonlyArray<{ test: RegExp; prefix: string }> = [
  { test: /^grok-/, prefix: 'x-ai/' },
  { test: /^deepseek-/, prefix: 'deepseek/' },
  { test: /^(?:gpt-|o[1-9])/, prefix: 'openai/' },
  { test: /^qwen/, prefix: 'qwen/' },
  { test: /^(?:mistral|devstral|codestral)/, prefix: 'mistralai/' },
  { test: /^kimi/, prefix: 'moonshotai/' },
  { test: /^glm-/, prefix: 'z-ai/' },
  { test: /^mimo-/, prefix: 'xiaomi/' },
];

function stripRoutingAndEffort(raw: string): { cleaned: string; hadFree: boolean } {
  let value = String(raw ?? '').trim();
  const hadFree = /(:free|-free)$/i.test(value);
  value = value.replace(/^(global|us|eu|apac)\.anthropic\./i, 'anthropic/');
  value = value.replace(/^(global|us|eu|apac)\.amazon\./i, 'amazon/');
  value = value.replace(/^~google\//i, 'google/');
  value = value.replace(/^(opencode-go|opencode|openrouter|freeai|kilo|grok-build|mistral)\//i, '');
  value = value.replace(/:(free|batch|nitro|floor|extended|thinking|exacto|tee)$/i, '');
  value = value.replace(/-free$/i, '');
  value = value.replace(/-(thinking|tiered)-(xhigh|high|medium|low|minimal|max|instant)$/i, '');
  value = value.replace(/-(xhigh|high|medium|low|minimal|instant|thinking|ultrafast|fast)$/i, '');
  value = value.replace(/-v\d+:\d+$/i, '');
  value = value.replace(/-\d{8}$/, '');
  return { cleaned: value, hadFree };
}

function normalizeClaudeVersion(slug: string): string {
  return slug.replace(/(claude-(?:opus|sonnet|haiku)-)(\d+)-(\d+)/i, '$1$2.$3');
}

function addGeminiCandidates(lower: string, push: (id: string) => void): void {
  if (!lower.startsWith('gemini-')) return;
  push(`google/${lower}`);
  push(`~google/${lower}`);
  const match = lower.match(/^gemini-\d+-([a-z]+)$/);
  if (match) push(`~google/gemini-${match[1]}-latest`);
}

function addVendorPrefixedCandidates(lower: string, claudeNorm: string, push: (id: string) => void): void {
  if (claudeNorm.startsWith('claude-')) push(`anthropic/${claudeNorm}`);
  addGeminiCandidates(lower, push);
  for (const rule of VENDOR_PREFIX_RULES) {
    if (rule.test.test(lower)) push(`${rule.prefix}${lower}`);
  }
}

function buildCandidates(rawModel: string, openRouterId?: string | null): { candidates: string[]; hadFree: boolean } {
  const candidates: string[] = [];
  const push = (id: string) => {
    if (id && !candidates.includes(id)) candidates.push(id);
  };

  let hadFree = false;
  const inputs = [openRouterId, rawModel].filter((item): item is string => Boolean(item?.trim()));

  for (const input of inputs) {
    const stripped = stripRoutingAndEffort(input);
    if (stripped.hadFree) hadFree = true;
    const lower = stripped.cleaned.toLowerCase();
    const claudeNorm = normalizeClaudeVersion(lower);
    push(lower);
    push(claudeNorm);
    if (!lower.includes('/')) addVendorPrefixedCandidates(lower, claudeNorm, push);
  }

  return { candidates, hadFree };
}

function safeNonNeg(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function isFiniteNonNeg(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function resolveConfiguredCachedRate(configured: ConfiguredModelPricing | null | undefined, priceIn: number): number {
  const cached = configured?.pricePerMTokensCachedIn;
  return isFiniteNonNeg(cached) ? cached : priceIn;
}

function computeConfiguredRateUsd(event: PriceUsageEventInput, priceIn: number, priceOut: number): number | null {
  const rawInput = safeNonNeg(event.inputTokens);
  const rawCacheRead = safeNonNeg(event.cacheReadTokens);
  const output = safeNonNeg(event.outputTokens);
  if (rawInput === 0 && rawCacheRead === 0 && output === 0) return null;

  const cached = event.cacheReadIncludedInInput ? Math.min(rawInput, rawCacheRead) : rawCacheRead;
  const uncachedInput = event.cacheReadIncludedInInput ? Math.max(0, rawInput - cached) : rawInput;
  const cachedRate = resolveConfiguredCachedRate(event.configuredPricing, priceIn);
  const usd = (uncachedInput * priceIn + cached * cachedRate + output * priceOut) / 1_000_000;
  return safeNonNeg(usd);
}

function resolveConfiguredLabel(event: PriceUsageEventInput): string {
  const orId = event.openRouterId?.trim();
  if (orId) return orId;
  return event.rawModel.trim() || 'unknown';
}

function computeConfiguredMeteredUsd(event: PriceUsageEventInput): PricedUsageResult | null {
  if (event.billingCategory !== UsageBillingCategory.METERED) return null;

  const resolvedLabel = resolveConfiguredLabel(event);
  const configured = event.configuredPricing;
  if (configured && isFiniteNonNeg(configured.pricePerMTokensIn) && isFiniteNonNeg(configured.pricePerMTokensOut)) {
    const configuredUsd = computeConfiguredRateUsd(event, configured.pricePerMTokensIn, configured.pricePerMTokensOut);
    if (configuredUsd !== null) {
      return { resolvedModel: resolvedLabel, pricingMethod: UsagePricingMethod.CONFIGURED, apiEquivUsd: configuredUsd };
    }
  }

  if (isFiniteNonNeg(event.recordedCostUsd)) {
    return { resolvedModel: resolvedLabel, pricingMethod: UsagePricingMethod.CONFIGURED, apiEquivUsd: event.recordedCostUsd };
  }

  return null;
}

function buildCatalogIndex(models: readonly OpenRouterCatalogModel[], aliases: readonly ModelAliasEntry[]): CatalogIndex {
  const paidById = new Map<string, OpenRouterCatalogModel>();
  const allById = new Map<string, OpenRouterCatalogModel>();
  const paidIds: string[] = [];

  for (const model of models) {
    const lowerId = model.modelId.toLowerCase();
    allById.set(lowerId, model);
    const isExcluded = EXCLUDED_PAID_SUFFIXES.some((suffix) => lowerId.endsWith(suffix));
    if (!model.isFree && !isExcluded) {
      paidById.set(lowerId, model);
      paidIds.push(lowerId);
    }
  }
  paidIds.sort((left, right) => right.localeCompare(left));

  const userAliases = new Map<string, string>();
  const defaultAliases = new Map<string, string>();
  for (const alias of aliases) {
    const key = alias.pattern.toLowerCase();
    const target = alias.targetModelId.toLowerCase();
    if (alias.isDefault) defaultAliases.set(key, target);
    else userAliases.set(key, target);
  }

  return { paidById, allById, paidIds, userAliases, defaultAliases };
}

function lookupPaidById(index: CatalogIndex, id: string | null | undefined): OpenRouterCatalogModel | null {
  if (!id) return null;
  const lowerId = id.toLowerCase();
  const direct = index.paidById.get(lowerId);
  if (direct) return direct;
  const altKey = lowerId.startsWith('~') ? lowerId.slice(1) : `~${lowerId}`;
  return index.paidById.get(altKey) ?? null;
}

function stripVendorPrefix(modelId: string): string {
  const slashIndex = modelId.indexOf('/');
  return slashIndex === -1 ? modelId : modelId.slice(slashIndex + 1);
}

function matchPrefixOrBare(index: CatalogIndex, candidate: string, bare: string): OpenRouterCatalogModel | null {
  const prefixHit = index.paidIds.find((id) => id.startsWith(`${candidate}-`) || id.startsWith(`${candidate}.`));
  if (prefixHit) return index.paidById.get(prefixHit) ?? null;
  if (bare.length < 6) return null;

  const bareHit = index.paidIds.find((id) => {
    const rhs = stripVendorPrefix(id);
    return rhs === bare || rhs.startsWith(`${bare}-`) || rhs.startsWith(`${bare}.`);
  });
  return bareHit ? (index.paidById.get(bareHit) ?? null) : null;
}

function matchDeepseekFamily(index: CatalogIndex, bare: string): OpenRouterCatalogModel | null {
  const match = bare.match(/^deepseek-v(\d+)-([a-z]+)$/);
  if (!match) return null;
  const regex = new RegExp(`^deepseek/deepseek-v${match[1]}(?:\\.\\d+)?-${match[2]}`);
  const hit = index.paidIds.find((id) => regex.test(id));
  return hit ? (index.paidById.get(hit) ?? null) : null;
}

function matchClaudeFamily(index: CatalogIndex, bare: string): OpenRouterCatalogModel | null {
  const match = bare.match(/^claude-(opus|sonnet|haiku)-(\d+)(?:\.\d+)?$/);
  if (!match) return null;
  const majorRegex = new RegExp(`^anthropic/claude-${match[1]}-${match[2]}(?:\\.\\d+)?$`);
  const majorHit = index.paidIds.find((id) => majorRegex.test(id));
  if (majorHit) return index.paidById.get(majorHit) ?? null;
  const tierRegex = new RegExp(`^anthropic/claude-${match[1]}-`);
  const tierHit = index.paidIds.find((id) => tierRegex.test(id));
  return tierHit ? (index.paidById.get(tierHit) ?? null) : null;
}

function findFirstMatchingPaidModel(index: CatalogIndex, patterns: ReadonlyArray<RegExp>): OpenRouterCatalogModel | null {
  for (const regex of patterns) {
    const hit = index.paidIds.find((id) => regex.test(id));
    if (hit) return index.paidById.get(hit) ?? null;
  }
  return null;
}

function matchGeminiFamily(index: CatalogIndex, bare: string): OpenRouterCatalogModel | null {
  const match = bare.match(/^gemini-(\d+)(?:\.(\d+))?-(pro|flash-lite|flash)(?:$|[-.])/);
  if (!match) return null;
  const [, major, minor, tier] = match;
  const patterns: RegExp[] = [];
  if (minor) patterns.push(new RegExp(`^~?google/gemini-${major}\\.${minor}-${tier}(?:$|[-.])`));
  patterns.push(new RegExp(`^~?google/gemini-${major}(?:\\.\\d+)?-${tier}(?:$|[-.])`));
  patterns.push(new RegExp(`^~?google/gemini-\\d+(?:\\.\\d+)?-${tier}(?:$|[-.])`));
  return findFirstMatchingPaidModel(index, patterns);
}

function findFamilyMatch(index: CatalogIndex, candidate: string): OpenRouterCatalogModel | null {
  const bare = stripVendorPrefix(candidate);
  return matchPrefixOrBare(index, candidate, bare) ?? matchDeepseekFamily(index, bare) ?? matchClaudeFamily(index, bare) ?? matchGeminiFamily(index, bare);
}

function resolveAliasTarget(index: CatalogIndex, target: string | undefined): ResolvedUsageModel | null {
  if (!target) return null;
  const model = lookupPaidById(index, target) ?? findFamilyMatch(index, target);
  if (!model) return null;
  return { model, resolvedModel: model.modelId, pricingMethod: UsagePricingMethod.ALIAS_REFERENCE };
}

function resolveScopedAlias(index: CatalogIndex, aliasMap: ReadonlyMap<string, string>, scopedKey: string, rawLower: string): ResolvedUsageModel | null {
  return resolveAliasTarget(index, aliasMap.get(scopedKey) ?? aliasMap.get(rawLower));
}

function resolveFromCatalogCandidates(index: CatalogIndex, candidates: readonly string[], hadFree: boolean): ResolvedUsageModel | null {
  const method = hadFree ? UsagePricingMethod.OPENROUTER_FREE_TO_PAID : UsagePricingMethod.OPENROUTER_EXACT;
  for (const candidate of candidates) {
    const exact = lookupPaidById(index, candidate);
    if (exact) return { model: exact, resolvedModel: exact.modelId, pricingMethod: method };
  }
  for (const candidate of candidates) {
    const family = findFamilyMatch(index, candidate);
    if (family) return { model: family, resolvedModel: family.modelId, pricingMethod: method };
  }
  return null;
}

function findMatchingTierOverride(
  overrides: readonly OpenRouterPricingTierOverride[] | null | undefined,
  promptContext: number,
): OpenRouterPricingTierOverride | null {
  if (!Array.isArray(overrides) || overrides.length === 0) return null;
  const sorted = [...overrides].sort((left, right) => left.minPromptTokens - right.minPromptTokens);
  let matched: OpenRouterPricingTierOverride | null = null;
  for (const override of sorted) {
    if (promptContext >= override.minPromptTokens) matched = override;
  }
  return matched;
}

function pickRate(overrideVal: number | null | undefined, baseVal: number | null | undefined, fallback: number): number {
  if (overrideVal != null) return overrideVal;
  return baseVal != null ? baseVal : fallback;
}

function resolveEffectiveRates(model: OpenRouterCatalogModel, promptContext: number): EffectiveTokenRates {
  const matched = findMatchingTierOverride(model.overrides, promptContext);
  const promptRate = pickRate(matched?.prompt, model.promptPrice, model.promptPrice);
  const completionRate = pickRate(matched?.completion, model.completionPrice, model.completionPrice);
  const cacheReadRate = pickRate(matched?.cacheRead, model.cacheReadPrice, promptRate * 0.1);
  const cacheWriteRate = pickRate(matched?.cacheWrite, model.cacheWritePrice, promptRate * 1.25);
  const cacheWrite1hRate = pickRate(matched?.cacheWrite1h, model.cacheWrite1hPrice, cacheWriteRate * 1.6);
  const reasoningRate = pickRate(matched?.reasoning, model.reasoningPrice, completionRate);
  return { promptRate, completionRate, cacheReadRate, cacheWriteRate, cacheWrite1hRate, reasoningRate };
}

function computeModelUsd(model: OpenRouterCatalogModel | null, tokens: UsageTokenPricingInput): number {
  if (!model) return 0;
  const rawInput = safeNonNeg(tokens.inputTokens);
  const rawCacheRead = safeNonNeg(tokens.cacheReadTokens);
  const cacheRead = tokens.cacheReadIncludedInInput ? Math.min(rawInput, rawCacheRead) : rawCacheRead;
  const input = tokens.cacheReadIncludedInInput ? Math.max(0, rawInput - cacheRead) : rawInput;
  const output = safeNonNeg(tokens.outputTokens);
  const cacheWrite = safeNonNeg(tokens.cacheWriteTokens);
  const cacheWrite1h = safeNonNeg(tokens.cacheWrite1hTokens);
  const reasoning = tokens.reasoningIncludedInOutput ? 0 : safeNonNeg(tokens.reasoningTokens);

  const promptContext = input + cacheRead + cacheWrite + cacheWrite1h;
  const rates = resolveEffectiveRates(model, promptContext);
  const usd =
    input * rates.promptRate +
    cacheRead * rates.cacheReadRate +
    cacheWrite * rates.cacheWriteRate +
    cacheWrite1h * rates.cacheWrite1hRate +
    output * rates.completionRate +
    reasoning * rates.reasoningRate;

  return Number.isFinite(usd) && usd > 0 ? usd : 0;
}

function isCursorRetailFallback(source: string, providerCostUsd?: number | null): boolean {
  return source === 'cursor' && typeof providerCostUsd === 'number' && Number.isFinite(providerCostUsd) && providerCostUsd > 0;
}

export function parseOverridesJson(overridesJson: string | null | undefined): OpenRouterPricingTierOverride[] | null {
  if (!overridesJson) return null;
  try {
    const parsed = JSON.parse(overridesJson);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return (parsed as OpenRouterPricingTierOverride[]).filter((item) => item && Number.isFinite(item.minPromptTokens));
  } catch {
    return null;
  }
}

export function entityToCatalogModel(entity: UsageOpenRouterModelEntity): OpenRouterCatalogModel {
  return {
    modelId: entity.modelId,
    name: entity.name ?? entity.modelId,
    contextLength: entity.contextLength ?? null,
    promptPrice: entity.promptPrice,
    completionPrice: entity.completionPrice,
    cacheReadPrice: entity.cacheReadPrice ?? null,
    cacheWritePrice: entity.cacheWritePrice ?? null,
    cacheWrite1hPrice: entity.cacheWrite1hPrice ?? null,
    reasoningPrice: entity.reasoningPrice ?? null,
    overrides: parseOverridesJson(entity.overridesJson),
    isFree: entity.isFree,
  };
}

@Injectable()
export class UsagePricingEngineService {
  createEngine(models: readonly OpenRouterCatalogModel[], aliases: readonly ModelAliasEntry[]): UsagePricingEngineInstance {
    const index = buildCatalogIndex(models, aliases);

    const resolveModel = (source: string, rawModel: string, providerCostUsd?: number | null, openRouterId?: string | null): ResolvedUsageModel => {
      const raw = String(rawModel ?? '').trim() || 'unknown';
      const rawLower = raw.toLowerCase();
      const scopedKey = `${String(source ?? '').toLowerCase()}:${rawLower}`;

      const userMatch = resolveScopedAlias(index, index.userAliases, scopedKey, rawLower);
      if (userMatch) return userMatch;

      const { candidates, hadFree } = buildCandidates(raw, openRouterId);
      const catalogMatch = resolveFromCatalogCandidates(index, candidates, hadFree);
      if (catalogMatch) return catalogMatch;

      if (isCursorRetailFallback(source, providerCostUsd)) {
        return { model: null, resolvedModel: `cursor:${rawLower}`, pricingMethod: UsagePricingMethod.CURSOR_RETAIL };
      }

      return (
        resolveScopedAlias(index, index.defaultAliases, scopedKey, rawLower) ?? { model: null, resolvedModel: null, pricingMethod: UsagePricingMethod.UNPRICED }
      );
    };

    const computeUsd = (model: OpenRouterCatalogModel | null, tokens: UsageTokenPricingInput): number => computeModelUsd(model, tokens);

    const priceEvent = (event: PriceUsageEventInput): PricedUsageResult => {
      const configuredResult = computeConfiguredMeteredUsd(event);
      if (configuredResult) return configuredResult;

      const resolved = resolveModel(event.source, event.rawModel, event.providerCostUsd, event.openRouterId);
      if (resolved.pricingMethod === UsagePricingMethod.CURSOR_RETAIL) {
        return { resolvedModel: resolved.resolvedModel, pricingMethod: UsagePricingMethod.CURSOR_RETAIL, apiEquivUsd: safeNonNeg(event.providerCostUsd) };
      }
      if (!resolved.model) {
        return { resolvedModel: null, pricingMethod: UsagePricingMethod.UNPRICED, apiEquivUsd: 0 };
      }
      return {
        resolvedModel: resolved.resolvedModel,
        pricingMethod: resolved.pricingMethod,
        apiEquivUsd: computeModelUsd(resolved.model, event),
      };
    };

    const getModelRateSummary = (modelId: string | null | undefined): ModelRateSummary | null => {
      if (!modelId) return null;
      const model = lookupPaidById(index, modelId) ?? index.allById.get(modelId.toLowerCase()) ?? null;
      if (!model) return null;
      return {
        modelId: model.modelId,
        name: model.name,
        promptPerMillion: model.promptPrice * 1_000_000,
        completionPerMillion: model.completionPrice * 1_000_000,
        cacheReadPerMillion: (model.cacheReadPrice ?? model.promptPrice * 0.1) * 1_000_000,
        cacheWritePerMillion: (model.cacheWritePrice ?? model.promptPrice * 1.25) * 1_000_000,
      };
    };

    const listPaidModels = (): PaidModelOption[] =>
      index.paidIds
        .map((id) => index.paidById.get(id))
        .filter((model): model is OpenRouterCatalogModel => model != null)
        .map((model) => ({
          modelId: model.modelId,
          name: model.name,
          promptPerMillion: model.promptPrice * 1_000_000,
          completionPerMillion: model.completionPrice * 1_000_000,
        }))
        .sort((left, right) => left.modelId.localeCompare(right.modelId));

    return { resolveModel, computeUsd, priceEvent, getModelRateSummary, listPaidModels };
  }

  async loadEngine(store: UsageStoreRepository): Promise<UsagePricingEngineInstance> {
    const [modelEntities, aliasEntities] = await Promise.all([store.listOpenRouterModels(), store.listAliases()]);
    return this.createEngine(
      modelEntities.map(entityToCatalogModel),
      aliasEntities.map((alias) => ({
        pattern: alias.pattern,
        targetModelId: alias.targetModelId,
        isDefault: alias.isDefault,
      })),
    );
  }
}
