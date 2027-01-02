import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { UsageCollectorSettingsEntity } from '../../domain/entities/usage-collector-settings.entity';
import { UsageExternalEventEntity } from '../../domain/entities/usage-external-event.entity';
import { UsageModelAliasEntity } from '../../domain/entities/usage-model-alias.entity';
import { UsageOpenRouterModelEntity } from '../../domain/entities/usage-openrouter-model.entity';
import { UsageQuotaSnapshotEntity } from '../../domain/entities/usage-quota-snapshot.entity';
import { UsageSourceWatermarkEntity } from '../../domain/entities/usage-source-watermark.entity';
import { UsageSubscriptionEntity } from '../../domain/entities/usage-subscription.entity';
import { UsageSyncRunEntity } from '../../domain/entities/usage-sync-run.entity';
import { UsagePricingMethod } from '../../domain/enums/usage-pricing-method.enum';
import {
  type ExternalSourceCountRow,
  type OAuthSuggestionRow,
  type OpenRouterCatalogMeta,
  type OpenRouterProviderCredentials,
  type ProviderSuggestionRow,
  type RawAcpProviderRow,
  type RawLilkaCallRow,
  type UnpricedExternalModelRow,
  UsageStoreRepository,
} from '../../domain/repositories/usage-store.repository';
import type { MatchableLilkaProject } from '../../domain/services/usage-project-matcher.service';

type RawProjectRow = {
  id: string;
  name: string;
  localFolderPath: string | null;
  subprojects: string | MatchableLilkaProject['subprojects'] | null;
  workspaceSelection: string | MatchableLilkaProject['workspaceSelection'] | null;
};

type RawOpenRouterProviderRow = {
  apiKey: string | null;
  baseUrl: string | null;
  credentials: string | Array<{ apiKey?: string }> | null;
};

const DEFAULT_BATCH_SIZE = 200;

function parseJsonColumn<T>(value: string | T | null | undefined): T | null {
  if (value == null) return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function nullableExpr(enabled: boolean, expr: string): string {
  return enabled ? expr : 'NULL';
}

function buildLilkaCallsSql(tables: ReadonlySet<string>, modelCallColumns: ReadonlySet<string>): string {
  const hasTraces = tables.has('execution_trace_entity');
  const hasProjects = hasTraces && tables.has('project_entity');
  const hasModels = tables.has('model_entity');
  const hasProviders = hasModels && tables.has('provider_entity');
  const hasTraceEvents = tables.has('trace_event_entity');
  const startedExpr = modelCallColumns.has('sentAt') ? 'COALESCE(model_call.sentAt, model_call.createdAt)' : 'model_call.createdAt';
  const completedExpr = nullableExpr(modelCallColumns.has('completedAt'), 'model_call.completedAt');
  const usageExpr = hasTraceEvents ? 'COALESCE(model_call.usage, terminal_event.payload)' : 'model_call.usage';

  const selectFields = [
    'model_call.id AS id',
    'model_call.executionId AS executionId',
    `${nullableExpr(hasTraces, 'trace.projectId')} AS projectId`,
    `${nullableExpr(hasProjects, 'project.name')} AS projectName`,
    `${nullableExpr(hasProjects, 'project.localFolderPath')} AS projectLocalFolderPath`,
    `${nullableExpr(hasProviders, 'provider.id')} AS providerId`,
    `${nullableExpr(hasProviders, 'provider.name')} AS providerName`,
    `${nullableExpr(hasProviders, 'provider.billingMode')} AS billingMode`,
    'model_call.modelId AS modelId',
    `${nullableExpr(modelCallColumns.has('credentialId'), 'model_call.credentialId')} AS credentialId`,
    `${nullableExpr(hasModels, 'model.name')} AS modelName`,
    `${nullableExpr(hasModels, 'model.openRouterId')} AS openRouterId`,
    `${nullableExpr(hasModels, 'model.pricePerMTokensIn')} AS pricePerMTokensIn`,
    `${nullableExpr(hasModels, 'model.pricePerMTokensOut')} AS pricePerMTokensOut`,
    `${nullableExpr(hasModels, 'model.pricePerMTokensCachedIn')} AS pricePerMTokensCachedIn`,
    'model_call.providerKind AS providerKind',
    'model_call.createdAt AS createdAt',
    `${startedExpr} AS startedAt`,
    `${completedExpr} AS completedAt`,
    `${usageExpr} AS usage`,
    `${nullableExpr(hasTraces, 'trace.metadata')} AS traceMetadata`,
    `${buildHookCallSql(hasTraceEvents)} AS hookCall`,
  ];

  const joins = buildLilkaCallsJoins({ hasTraces, hasProjects, hasModels, hasProviders, hasTraceEvents });
  const whereClause = hasTraceEvents ? '(model_call.usage IS NOT NULL OR terminal_event.payload IS NOT NULL)' : 'model_call.usage IS NOT NULL';

  return `SELECT ${selectFields.join(', ')} FROM execution_model_call_entity model_call ${joins.join(' ')} WHERE ${whereClause} ORDER BY model_call.createdAt DESC`;
}

function buildHookCallSql(hasTraceEvents: boolean): string {
  if (!hasTraceEvents) return '0';
  return `CASE WHEN EXISTS (SELECT 1 FROM trace_event_entity hook_event WHERE hook_event.traceId = model_call.executionId AND hook_event.type = 'hook.model-run.started') THEN 1 ELSE 0 END`;
}

function buildLilkaCallsJoins(flags: {
  hasTraces: boolean;
  hasProjects: boolean;
  hasModels: boolean;
  hasProviders: boolean;
  hasTraceEvents: boolean;
}): string[] {
  const joins: string[] = [];
  if (flags.hasTraces) joins.push('LEFT JOIN execution_trace_entity trace ON trace.id = model_call.executionId');
  if (flags.hasProjects) joins.push('LEFT JOIN project_entity project ON project.id = trace.projectId');
  if (flags.hasModels) joins.push('LEFT JOIN model_entity model ON model.id = model_call.modelId');
  if (flags.hasProviders) joins.push('LEFT JOIN provider_entity provider ON provider.id = model.providerId');
  if (flags.hasTraceEvents) {
    joins.push(
      "LEFT JOIN trace_event_entity terminal_event ON terminal_event.modelCallId = model_call.id AND terminal_event.type = 'model.response.completed'",
    );
  }
  return joins;
}

@Injectable()
export class TypeOrmUsageStoreRepository extends UsageStoreRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  findCollectorSettings(id: string): Promise<UsageCollectorSettingsEntity | null> {
    return this.dataSource.getRepository(UsageCollectorSettingsEntity).findOne({ where: { id } });
  }

  saveCollectorSettings(data: Partial<UsageCollectorSettingsEntity> & { id: string }): Promise<UsageCollectorSettingsEntity> {
    return serializeDataSourceWrite(this.dataSource, () => {
      const repo = this.dataSource.getRepository(UsageCollectorSettingsEntity);
      return repo.save(repo.create(data));
    });
  }

  listSubscriptions(): Promise<UsageSubscriptionEntity[]> {
    return this.dataSource.getRepository(UsageSubscriptionEntity).find({
      order: { active: 'DESC', planTier: 'ASC', name: 'ASC' },
    });
  }

  findSubscriptionById(id: string): Promise<UsageSubscriptionEntity | null> {
    return this.dataSource.getRepository(UsageSubscriptionEntity).findOne({ where: { id } });
  }

  saveSubscription(data: Partial<UsageSubscriptionEntity>): Promise<UsageSubscriptionEntity> {
    return serializeDataSourceWrite(this.dataSource, () => {
      const repo = this.dataSource.getRepository(UsageSubscriptionEntity);
      return repo.save(repo.create(data));
    });
  }

  async deleteSubscription(id: string): Promise<boolean> {
    const result = await serializeDataSourceWrite(this.dataSource, () => this.dataSource.getRepository(UsageSubscriptionEntity).delete({ id }));
    return Boolean(result.affected);
  }

  async updateLinkedProviderBillingMode(providerId: string, billingMode: string): Promise<void> {
    try {
      await serializeDataSourceWrite(this.dataSource, () =>
        this.dataSource.query('UPDATE provider_entity SET billingMode = ? WHERE id = ?', [billingMode, providerId]),
      );
    } catch {
      // Optional cross-module table may be absent in minimal schemas.
    }
  }

  async findConnectedOAuthRows(): Promise<OAuthSuggestionRow[]> {
    try {
      return (await this.dataSource.query(
        `SELECT id, providerName, status, label, userEmail FROM oauth_connection_entity WHERE status = 'connected'`,
      )) as OAuthSuggestionRow[];
    } catch {
      try {
        return (await this.dataSource.query(`SELECT providerName, status FROM oauth_connection_entity WHERE status = 'connected'`)) as OAuthSuggestionRow[];
      } catch {
        return [];
      }
    }
  }

  async findBillableProviderRows(): Promise<ProviderSuggestionRow[]> {
    try {
      return (await this.dataSource.query(
        `SELECT id, name, billingMode FROM provider_entity WHERE billingMode IN ('subscription', 'enterprise', 'metered')`,
      )) as ProviderSuggestionRow[];
    } catch {
      return [];
    }
  }

  async listAcpProviderRows(): Promise<RawAcpProviderRow[]> {
    const tables = await this.listExistingTables();
    if (!tables.has('acp_provider_entity')) return [];
    try {
      return (await this.dataSource.query('SELECT id, name, command, registryId FROM acp_provider_entity')) as RawAcpProviderRow[];
    } catch {
      return [];
    }
  }

  async findExternalEventSourceCounts(): Promise<ExternalSourceCountRow[]> {
    try {
      const rows = (await this.dataSource
        .getRepository(UsageExternalEventEntity)
        .createQueryBuilder('event')
        .select('event.source', 'source')
        .addSelect('COUNT(*)', 'eventCount')
        .groupBy('event.source')
        .getRawMany()) as Array<{ source?: string; eventCount?: string | number }>;
      return rows.map((row) => ({
        source: String(row.source ?? ''),
        eventCount: Number(row.eventCount) || 0,
      }));
    } catch {
      return [];
    }
  }

  listAliases(): Promise<UsageModelAliasEntity[]> {
    return this.dataSource.getRepository(UsageModelAliasEntity).find({
      order: { isDefault: 'ASC', pattern: 'ASC' },
    });
  }

  async listAliasPatterns(): Promise<string[]> {
    const rows = await this.dataSource.getRepository(UsageModelAliasEntity).find({ select: ['pattern'] });
    return rows.map((row) => row.pattern);
  }

  saveAliases(items: Array<Partial<UsageModelAliasEntity>>): Promise<UsageModelAliasEntity[]> {
    return serializeDataSourceWrite(this.dataSource, () => {
      const repo = this.dataSource.getRepository(UsageModelAliasEntity);
      return repo.save(items.map((item) => repo.create(item)));
    });
  }

  saveAlias(item: Partial<UsageModelAliasEntity>): Promise<UsageModelAliasEntity> {
    return serializeDataSourceWrite(this.dataSource, () => {
      const repo = this.dataSource.getRepository(UsageModelAliasEntity);
      return repo.save(repo.create(item));
    });
  }

  async deleteAliasesByPatternInsensitive(pattern: string): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () =>
      this.dataSource
        .getRepository(UsageModelAliasEntity)
        .createQueryBuilder()
        .delete()
        .from(UsageModelAliasEntity)
        .where('LOWER(pattern) = LOWER(:pattern)', { pattern })
        .execute(),
    );
  }

  listOpenRouterModels(): Promise<UsageOpenRouterModelEntity[]> {
    return this.dataSource.getRepository(UsageOpenRouterModelEntity).find();
  }

  async getOpenRouterCatalogMeta(): Promise<OpenRouterCatalogMeta> {
    try {
      const raw = (await this.dataSource
        .getRepository(UsageOpenRouterModelEntity)
        .createQueryBuilder('model')
        .select('COUNT(*)', 'count')
        .addSelect('MAX(model.fetchedAtMs)', 'fetchedAtMs')
        .getRawOne()) as { count?: string | number; fetchedAtMs?: string | number | null } | undefined;
      return {
        modelCount: Number(raw?.count) || 0,
        fetchedAtMs: raw?.fetchedAtMs != null ? Number(raw.fetchedAtMs) : null,
      };
    } catch {
      return { modelCount: 0, fetchedAtMs: null };
    }
  }

  async saveOpenRouterModelsBatch(items: Array<Partial<UsageOpenRouterModelEntity>>, batchSize = DEFAULT_BATCH_SIZE): Promise<void> {
    if (items.length === 0) return;
    const deduped = new Map<string, Partial<UsageOpenRouterModelEntity>>();
    for (const item of items) {
      if (item.modelId) deduped.set(item.modelId, item);
    }
    const rows = [...deduped.values()];
    const safeBatchSize = Math.min(batchSize, 50);
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const txRepo = manager.getRepository(UsageOpenRouterModelEntity);
      for (let offset = 0; offset < rows.length; offset += safeBatchSize) {
        await txRepo.upsert(rows.slice(offset, offset + safeBatchSize), ['modelId']);
      }
    });
  }

  async listUnpricedExternalModels(limit = 100): Promise<UnpricedExternalModelRow[]> {
    const raw = (await this.dataSource
      .getRepository(UsageExternalEventEntity)
      .createQueryBuilder('event')
      .select('event.source', 'source')
      .addSelect('event.rawModel', 'rawModel')
      .addSelect('COUNT(*)', 'requests')
      .addSelect('COALESCE(SUM(event.totalTokens), 0)', 'totalTokens')
      .where('event.pricingMethod = :method', { method: UsagePricingMethod.UNPRICED })
      .groupBy('event.source')
      .addGroupBy('event.rawModel')
      .orderBy('totalTokens', 'DESC')
      .limit(limit)
      .getRawMany()) as Array<{ source?: string; rawModel?: string; requests?: string | number; totalTokens?: string | number }>;

    return raw.map((row) => ({
      source: String(row.source ?? ''),
      rawModel: String(row.rawModel ?? ''),
      requests: Number(row.requests) || 0,
      totalTokens: Number(row.totalTokens) || 0,
    }));
  }

  async listExternalEvents(): Promise<UsageExternalEventEntity[]> {
    const rows = (await this.dataSource.query(
      'SELECT id, eventKey, source, subProvider, defaultBillingMode, occurredAtMs, localDay, localWeek, localMonth, sessionId, cwd, projectId, projectName, rawModel, resolvedModel, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, cacheWrite1hTokens, reasoningTokens, reasoningIncludedInOutput, totalTokens, providerCredits, providerCostUsd, providerChargedUsd, apiEquivUsd, tokenAccuracy, pricingMethod, createdAtMs FROM usage_external_event_entity',
    )) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      ...(row as unknown as UsageExternalEventEntity),
      reasoningIncludedInOutput: Boolean(row.reasoningIncludedInOutput),
    }));
  }

  async saveExternalEventsBatch(events: UsageExternalEventEntity[], batchSize = DEFAULT_BATCH_SIZE): Promise<void> {
    if (events.length === 0) return;
    const safeBatchSize = Math.min(batchSize, 25);
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const txRepo = manager.getRepository(UsageExternalEventEntity);
      for (let offset = 0; offset < events.length; offset += safeBatchSize) {
        await txRepo.save(events.slice(offset, offset + safeBatchSize));
      }
    });
  }

  async upsertExternalEventsBatch(rows: Array<Partial<UsageExternalEventEntity>>, batchSize = DEFAULT_BATCH_SIZE): Promise<void> {
    if (rows.length === 0) return;
    const deduped = new Map<string, Partial<UsageExternalEventEntity>>();
    for (const row of rows) {
      if (row.eventKey) deduped.set(row.eventKey, row);
    }
    const uniqueRows = [...deduped.values()];
    const safeBatchSize = Math.min(batchSize, 25);
    const updateColumns = [
      'source',
      'subProvider',
      'defaultBillingMode',
      'occurredAtMs',
      'localDay',
      'localWeek',
      'localMonth',
      'sessionId',
      'cwd',
      'projectId',
      'projectName',
      'rawModel',
      'resolvedModel',
      'inputTokens',
      'outputTokens',
      'cacheReadTokens',
      'cacheWriteTokens',
      'cacheWrite1hTokens',
      'reasoningTokens',
      'reasoningIncludedInOutput',
      'totalTokens',
      'providerCredits',
      'providerCostUsd',
      'providerChargedUsd',
      'apiEquivUsd',
      'tokenAccuracy',
      'pricingMethod',
      'createdAtMs',
    ];
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const txRepo = manager.getRepository(UsageExternalEventEntity);
      for (let offset = 0; offset < uniqueRows.length; offset += safeBatchSize) {
        const chunk = uniqueRows.slice(offset, offset + safeBatchSize).map((item) => {
          const { id: _ignoredId, ...rest } = item;
          return rest;
        });
        await txRepo.createQueryBuilder().insert().into(UsageExternalEventEntity).values(chunk).orUpdate(updateColumns, ['eventKey']).execute();
      }
    });
  }

  listWatermarksBySource(source: string): Promise<UsageSourceWatermarkEntity[]> {
    return this.dataSource.getRepository(UsageSourceWatermarkEntity).find({ where: { source } });
  }

  async saveWatermarks(items: Array<Partial<UsageSourceWatermarkEntity>>): Promise<void> {
    if (items.length === 0) return;
    // Deduplicate by composite primary key (source, scope) keeping the latest entry,
    // and upsert in bounded chunks so large sources (e.g. >1,000 Kiro session files)
    // never exceed SQLite's expression tree depth limit (1000) or parameter limit.
    const deduped = new Map<string, Partial<UsageSourceWatermarkEntity>>();
    for (const item of items) {
      deduped.set(`${item.source ?? ''}\0${item.scope ?? ''}`, item);
    }
    const rows = [...deduped.values()];
    const safeBatchSize = 50;
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const txRepo = manager.getRepository(UsageSourceWatermarkEntity);
      for (let offset = 0; offset < rows.length; offset += safeBatchSize) {
        await txRepo.upsert(rows.slice(offset, offset + safeBatchSize), ['source', 'scope']);
      }
    });
  }

  async listSyncRuns(): Promise<UsageSyncRunEntity[]> {
    try {
      return await this.dataSource.getRepository(UsageSyncRunEntity).find({ order: { source: 'ASC' } });
    } catch {
      return [];
    }
  }

  async saveSyncRun(item: Partial<UsageSyncRunEntity>): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, async () => {
      const repo = this.dataSource.getRepository(UsageSyncRunEntity);
      await repo.save(repo.create(item));
    });
  }

  listQuotaSnapshots(): Promise<UsageQuotaSnapshotEntity[]> {
    return this.dataSource.getRepository(UsageQuotaSnapshotEntity).find();
  }

  async saveQuotaSnapshot(item: Partial<UsageQuotaSnapshotEntity>): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, async () => {
      const repo = this.dataSource.getRepository(UsageQuotaSnapshotEntity);
      await repo.save(repo.create(item));
    });
  }

  async listMatchableProjects(): Promise<MatchableLilkaProject[]> {
    const tables = await this.listExistingTables();
    if (!tables.has('project_entity')) return [];
    try {
      const rows = (await this.dataSource.query('SELECT id, name, localFolderPath, subprojects, workspaceSelection FROM project_entity')) as RawProjectRow[];
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        localFolderPath: row.localFolderPath ?? null,
        subprojects: parseJsonColumn<MatchableLilkaProject['subprojects']>(row.subprojects),
        workspaceSelection: parseJsonColumn<MatchableLilkaProject['workspaceSelection']>(row.workspaceSelection),
      }));
    } catch {
      return [];
    }
  }

  async listLilkaModelCallRows(): Promise<RawLilkaCallRow[]> {
    const tables = await this.listExistingTables();
    if (!tables.has('execution_model_call_entity')) return [];
    const modelCallColumns = await this.listTableColumns('execution_model_call_entity');
    const sql = buildLilkaCallsSql(tables, modelCallColumns);
    return (await this.dataSource.query(sql)) as RawLilkaCallRow[];
  }

  async findOpenRouterProviderCredentials(): Promise<OpenRouterProviderCredentials> {
    try {
      const rows = (await this.dataSource.query(
        `SELECT apiKey, baseUrl, credentials FROM provider_entity WHERE LOWER(name) = 'openrouter' LIMIT 1`,
      )) as RawOpenRouterProviderRow[];
      return extractOpenRouterCredentials(rows[0]);
    } catch {
      return { apiKey: null, baseUrl: null };
    }
  }

  private async listExistingTables(): Promise<Set<string>> {
    try {
      const rows = (await this.dataSource.query(`SELECT name FROM sqlite_master WHERE type = 'table'`)) as Array<{ name: string }>;
      return new Set(rows.map((row) => row.name));
    } catch {
      return new Set<string>();
    }
  }

  private async listTableColumns(tableName: string): Promise<Set<string>> {
    try {
      const rows = (await this.dataSource.query(`PRAGMA table_info(${tableName})`)) as Array<{ name: string }>;
      return new Set(rows.map((row) => row.name));
    } catch {
      return new Set<string>();
    }
  }
}

function findFirstCredentialKey(raw: RawOpenRouterProviderRow['credentials']): string | null {
  const credentials = parseJsonColumn<Array<{ apiKey?: string }>>(raw);
  if (!Array.isArray(credentials)) return null;
  for (const item of credentials) {
    const trimmed = typeof item?.apiKey === 'string' ? item.apiKey.trim() : '';
    if (trimmed) return trimmed;
  }
  return null;
}

function extractOpenRouterCredentials(row: RawOpenRouterProviderRow | undefined): OpenRouterProviderCredentials {
  if (!row) return { apiKey: null, baseUrl: null };
  const directKey = typeof row.apiKey === 'string' ? row.apiKey.trim() : '';
  const apiKey = directKey || findFirstCredentialKey(row.credentials);
  const baseUrl = typeof row.baseUrl === 'string' ? row.baseUrl.trim() || null : null;
  return { apiKey, baseUrl };
}
