import type { ChipTone } from '@/client/lilka/components/atoms/Chip';

export type ModelListItem = {
  id: string;
  name: string;
  contextWindow?: number | null;
  openRouterId?: string | null;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
  pricePerMTokensCachedIn?: number | null;
  provider?: { id: string; name: string; billingMode: 'local' | 'metered' | 'unknown' } | null;
};

export type ModelMetadataStatus = 'enriched' | 'partial' | 'pending';

const EXPERIMENTAL_PATTERN = /(?:^|[/_-])(?:exp(?:erimental)?|preview|beta|alpha|nightly|unstable|test|canary|dev|internal)(?:$|[/_-])/i;

export function modelMetadataStatus(model: ModelListItem): ModelMetadataStatus {
  if (model.openRouterId) return 'enriched';
  if (model.contextWindow && model.contextWindow > 0) return 'partial';
  return 'pending';
}

export function modelMetadataBadge(status: ModelMetadataStatus): { label: string; tone: ChipTone } {
  switch (status) {
    case 'enriched':
      return { label: 'Sincronizado', tone: 'ok' };
    case 'partial':
      return { label: 'Manual', tone: 'info' };
    default:
      return { label: 'Metadados pendentes', tone: 'default' };
  }
}

export function formatContextWindow(contextWindow?: number | null): string | null {
  if (!contextWindow || contextWindow <= 0) return null;
  return `${new Intl.NumberFormat('pt-BR').format(contextWindow)} tokens`;
}

export function isExperimentalModelName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return EXPERIMENTAL_PATTERN.test(normalized);
}

export type ModelDisplayBucket = 'ready' | 'pendingMetadata' | 'experimental';

export function modelDisplayBucket(model: ModelListItem): ModelDisplayBucket {
  if (isExperimentalModelName(model.name)) return 'experimental';
  if (modelMetadataStatus(model) === 'pending') return 'pendingMetadata';
  return 'ready';
}

export function groupModelsWithinProvider(models: ModelListItem[]): Array<{ bucket: ModelDisplayBucket; label: string; models: ModelListItem[] }> {
  const buckets: Record<ModelDisplayBucket, ModelListItem[]> = {
    ready: [],
    pendingMetadata: [],
    experimental: [],
  };

  for (const model of models) {
    buckets[modelDisplayBucket(model)].push(model);
  }

  const sections: Array<{ bucket: ModelDisplayBucket; label: string; models: ModelListItem[] }> = [];

  if (buckets.ready.length > 0) {
    sections.push({ bucket: 'ready', label: 'Com metadados', models: buckets.ready });
  }
  if (buckets.pendingMetadata.length > 0) {
    sections.push({ bucket: 'pendingMetadata', label: 'Metadados pendentes', models: buckets.pendingMetadata });
  }
  if (buckets.experimental.length > 0) {
    sections.push({ bucket: 'experimental', label: 'Experimentais', models: buckets.experimental });
  }

  return sections;
}

export function countPendingMetadata(models: ModelListItem[]): number {
  return models.filter((model) => modelMetadataStatus(model) === 'pending' && !isExperimentalModelName(model.name)).length;
}

export function formatSyncSummary(synced: number, failedCount: number): string {
  if (failedCount > 0) {
    return `${synced} provider(s) sincronizado(s), ${failedCount} com falha`;
  }
  return `${synced} provider(s) sincronizado(s)`;
}

export function formatLastSyncLabel(syncedAt: Date): string {
  return `Última sincronização: ${syncedAt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}
