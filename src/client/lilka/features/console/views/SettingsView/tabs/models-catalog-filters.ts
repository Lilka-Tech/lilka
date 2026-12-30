import {
  isSubscriptionModel,
  type ModelListItem,
  modelCapabilityChips,
  modelMetadataStatus,
  modelSearchableCapabilitiesText,
  providerDisplayName,
} from '@/client/lilka/features/console/modelPresentation';
import { type ModelCapability, modelHasCapability } from '@/shared/models/model-capabilities';
import { type ModelPipelineTask, modelMatchesPipelineTask } from '@/shared/models/model-pipeline-tasks';

export type ModelSourceKind = 'synced' | 'manual' | 'subscription' | 'pending';

export type CatalogFilterState = {
  pipelineTask: ModelPipelineTask | 'all';
  providerKey: string;
  capability: ModelCapability | 'all';
  source: ModelSourceKind | 'all';
  search: string;
};

export const MISSING_PROVIDER_KEY = '__missing-provider';
const SOURCE_ORDER: readonly ModelSourceKind[] = ['synced', 'subscription', 'manual', 'pending'];

export function resolveModelProviderKey(model: ModelListItem): string {
  return model.provider?.id ?? MISSING_PROVIDER_KEY;
}

export function resolveModelSourceKind(model: ModelListItem): ModelSourceKind {
  if (model.capabilitiesManualOverride) return 'manual';
  if (isSubscriptionModel(model)) return 'subscription';
  const status = modelMetadataStatus(model);
  if (status === 'enriched') return 'synced';
  if (status === 'partial') return 'manual';
  return 'pending';
}

export function collectProviderFilterOptions(models: readonly ModelListItem[]): Array<{ key: string; label: string; count: number }> {
  const counts = new Map<string, { label: string; count: number }>();
  for (const model of models) {
    const key = resolveModelProviderKey(model);
    const label = providerDisplayName(model.provider?.name);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { label, count: 1 });
    }
  }
  return [...counts.entries()]
    .map(([key, entry]) => ({ key, label: entry.label, count: entry.count }))
    .sort((left, right) => left.label.localeCompare(right.label, undefined, { sensitivity: 'base' }));
}

export function collectCapabilityFilterOptions(models: readonly ModelListItem[]): Array<{ capability: ModelCapability; label: string; count: number }> {
  const counts = new Map<ModelCapability, { label: string; count: number }>();
  for (const model of models) {
    const seen = new Set<ModelCapability>();
    for (const chip of modelCapabilityChips(model)) {
      if (seen.has(chip.capability)) continue;
      seen.add(chip.capability);
      const existing = counts.get(chip.capability);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(chip.capability, { label: chip.label, count: 1 });
      }
    }
  }
  return [...counts.entries()]
    .map(([capability, entry]) => ({ capability, label: entry.label, count: entry.count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, undefined, { sensitivity: 'base' }));
}

export function collectSourceFilterOptions(models: readonly ModelListItem[]): Array<{ kind: ModelSourceKind; count: number }> {
  const counts = new Map<ModelSourceKind, number>();
  for (const model of models) {
    const kind = resolveModelSourceKind(model);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return SOURCE_ORDER.filter((kind) => (counts.get(kind) ?? 0) > 0).map((kind) => ({
    kind,
    count: counts.get(kind) ?? 0,
  }));
}

export function matchesCatalogFilters(model: ModelListItem, providerName: string, filters: CatalogFilterState): boolean {
  if (filters.pipelineTask !== 'all' && !modelMatchesPipelineTask(model, filters.pipelineTask)) return false;
  if (filters.providerKey !== 'all' && resolveModelProviderKey(model) !== filters.providerKey) return false;
  if (filters.capability !== 'all' && !modelHasCapability(model, filters.capability)) return false;
  if (filters.source !== 'all' && resolveModelSourceKind(model) !== filters.source) return false;

  const query = filters.search.trim().toLowerCase();
  if (!query) return true;
  const haystack = `${model.name} ${providerName} ${modelSearchableCapabilitiesText(model)}`.toLowerCase();
  return haystack.includes(query);
}
