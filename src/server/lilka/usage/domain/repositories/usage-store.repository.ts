import type { UsageCollectorSettingsEntity } from '../entities/usage-collector-settings.entity';
import type { UsageExternalEventEntity } from '../entities/usage-external-event.entity';
import type { UsageModelAliasEntity } from '../entities/usage-model-alias.entity';
import type { UsageOpenRouterModelEntity } from '../entities/usage-openrouter-model.entity';
import type { UsageQuotaSnapshotEntity } from '../entities/usage-quota-snapshot.entity';
import type { UsageSourceWatermarkEntity } from '../entities/usage-source-watermark.entity';
import type { UsageSubscriptionEntity } from '../entities/usage-subscription.entity';
import type { UsageSyncRunEntity } from '../entities/usage-sync-run.entity';
import type { MatchableLilkaProject } from '../services/usage-project-matcher.service';

export type OAuthSuggestionRow = {
  id?: string;
  providerName: string;
  status: string;
  label?: string | null;
  userEmail?: string | null;
};

export type ProviderSuggestionRow = {
  id: string;
  name: string;
  billingMode: string | null;
};

export type RawAcpProviderRow = {
  id: string;
  name: string;
  command: string | null;
  registryId: string | null;
};

export type ExternalSourceCountRow = {
  source: string;
  eventCount: number;
};

export type OpenRouterCatalogMeta = {
  modelCount: number;
  fetchedAtMs: number | null;
};

export type UnpricedExternalModelRow = {
  source: string;
  rawModel: string;
  requests: number;
  totalTokens: number;
};

export type OpenRouterProviderCredentials = {
  apiKey: string | null;
  baseUrl: string | null;
};

export type RawLilkaCallRow = {
  id: string;
  executionId: string;
  projectId: string | null;
  projectName: string | null;
  projectLocalFolderPath: string | null;
  providerId: string | null;
  providerName: string | null;
  billingMode: string | null;
  modelId: string | null;
  credentialId?: string | null;
  modelName: string | null;
  openRouterId: string | null;
  pricePerMTokensIn: number | null;
  pricePerMTokensOut: number | null;
  pricePerMTokensCachedIn: number | null;
  providerKind: string | null;
  createdAt: string | Date | number | null;
  startedAt: string | Date | number | null;
  completedAt: string | Date | number | null;
  usage: string | Record<string, unknown> | null;
  traceMetadata: string | Record<string, unknown> | null;
  hookCall: number | boolean;
};

export abstract class UsageStoreRepository {
  abstract findCollectorSettings(id: string): Promise<UsageCollectorSettingsEntity | null>;
  abstract saveCollectorSettings(data: Partial<UsageCollectorSettingsEntity> & { id: string }): Promise<UsageCollectorSettingsEntity>;

  abstract listSubscriptions(): Promise<UsageSubscriptionEntity[]>;
  abstract findSubscriptionById(id: string): Promise<UsageSubscriptionEntity | null>;
  abstract saveSubscription(data: Partial<UsageSubscriptionEntity>): Promise<UsageSubscriptionEntity>;
  abstract deleteSubscription(id: string): Promise<boolean>;
  abstract updateLinkedProviderBillingMode(providerId: string, billingMode: string): Promise<void>;

  abstract findConnectedOAuthRows(): Promise<OAuthSuggestionRow[]>;
  abstract findBillableProviderRows(): Promise<ProviderSuggestionRow[]>;
  abstract listAcpProviderRows(): Promise<RawAcpProviderRow[]>;
  abstract findExternalEventSourceCounts(): Promise<ExternalSourceCountRow[]>;

  abstract listAliases(): Promise<UsageModelAliasEntity[]>;
  abstract listAliasPatterns(): Promise<string[]>;
  abstract saveAliases(items: Array<Partial<UsageModelAliasEntity>>): Promise<UsageModelAliasEntity[]>;
  abstract saveAlias(item: Partial<UsageModelAliasEntity>): Promise<UsageModelAliasEntity>;
  abstract deleteAliasesByPatternInsensitive(pattern: string): Promise<void>;

  abstract listOpenRouterModels(): Promise<UsageOpenRouterModelEntity[]>;
  abstract getOpenRouterCatalogMeta(): Promise<OpenRouterCatalogMeta>;
  abstract saveOpenRouterModelsBatch(items: Array<Partial<UsageOpenRouterModelEntity>>, batchSize?: number): Promise<void>;
  abstract listUnpricedExternalModels(limit?: number): Promise<UnpricedExternalModelRow[]>;

  abstract listExternalEvents(): Promise<UsageExternalEventEntity[]>;
  abstract saveExternalEventsBatch(events: UsageExternalEventEntity[], batchSize?: number): Promise<void>;
  abstract upsertExternalEventsBatch(rows: Array<Partial<UsageExternalEventEntity>>, batchSize?: number): Promise<void>;

  abstract listWatermarksBySource(source: string): Promise<UsageSourceWatermarkEntity[]>;
  abstract saveWatermarks(items: Array<Partial<UsageSourceWatermarkEntity>>): Promise<void>;

  abstract listSyncRuns(): Promise<UsageSyncRunEntity[]>;
  abstract saveSyncRun(item: Partial<UsageSyncRunEntity>): Promise<void>;

  abstract listQuotaSnapshots(): Promise<UsageQuotaSnapshotEntity[]>;
  abstract saveQuotaSnapshot(item: Partial<UsageQuotaSnapshotEntity>): Promise<void>;

  abstract listMatchableProjects(): Promise<MatchableLilkaProject[]>;
  abstract listLilkaModelCallRows(): Promise<RawLilkaCallRow[]>;
  abstract findOpenRouterProviderCredentials(): Promise<OpenRouterProviderCredentials>;
}
