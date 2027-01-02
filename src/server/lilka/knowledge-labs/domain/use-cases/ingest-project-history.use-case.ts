import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';
import { EnsureProjectDefaultKnowledgeLabService } from '../services/ensure-project-default-knowledge-lab.service';
import { KnowledgeVectorStoreService } from '../services/knowledge-vector-store.service';
import { LocalEmbeddingProviderService } from '../services/local-embedding-provider.service';
import {
  ALL_PROJECT_HISTORY_ORIGINS,
  collectItemsByOrigin,
  type DerivedProjectIndexItem,
  type ProjectHistoryOrigin,
} from '../services/project-index-collectors.helper';
import { AddKnowledgeSourceUseCase } from './add-knowledge-source.use-case';
import { ProcessKnowledgeSourceUseCase } from './process-knowledge-source.use-case';
import { RemoveKnowledgeSourceUseCase } from './remove-knowledge-source.use-case';

export type { ProjectHistoryOrigin } from '../services/project-index-collectors.helper';

export interface IngestProjectHistoryInput {
  projectId: UUID;
  /** Which origins to ingest. Defaults to all five. */
  origins?: ProjectHistoryOrigin[];
  /** Ingest a single item only (used by the automatic post-chat hook). */
  onlyRefId?: string;
  /** Reprocess existing unchanged sources when marked `stale` (e.g. after switching embedding model). */
  forceReprocessStale?: boolean;
}

export interface IngestProjectHistoryResult {
  labId: UUID;
  created: number;
  updated: number;
  skipped: number;
  processed: number;
}

export interface ProjectIndexOriginStatus {
  indexed: number;
  pending: number;
  total: number;
}

export interface ProjectIndexStatusResult {
  labId: UUID | null;
  enabled: boolean;
  autoIngestConversations: boolean;
  totalSources: number;
  readySources: number;
  staleSources: number;
  totalChunks: number;
  lastIndexedAt: string | null;
  byOrigin: Record<ProjectHistoryOrigin, ProjectIndexOriginStatus>;
  retrievalMode: 'hybrid' | 'lexical';
  embeddingModel: string | null;
  embeddingProvider: string | null;
  embeddingDimension: number | null;
}

type ExistingDerivedRecord = { id: UUID; origin: string; refId: string; status: KnowledgeSourceStatus; contentHash: string | null };

const MAX_DERIVED_CHARS = 200_000;

function zeroOriginCounts(): Record<ProjectHistoryOrigin, number> {
  return { dotagents: 0, conversation: 0, task: 0, memory: 0, chronicle: 0 };
}

function indexExistingSources(sources: readonly KnowledgeSourceEntity[]): Map<string, ExistingDerivedRecord> {
  const byKey = new Map<string, ExistingDerivedRecord>();
  for (const source of sources) {
    const origin = source.metadata?.origin;
    const refId = source.metadata?.sourceRefId;
    if (typeof origin !== 'string' || typeof refId !== 'string') continue;
    byKey.set(`${origin}:${refId}`, { id: source.id, origin, refId, status: source.status, contentHash: source.contentHash ?? null });
  }
  return byKey;
}

function recordSourceOrigin(source: KnowledgeSourceEntity, activeKeys: Set<string>, indexedByOrigin: Record<ProjectHistoryOrigin, number>): void {
  const origin = source.metadata?.origin;
  const refId = source.metadata?.sourceRefId;
  if (typeof origin !== 'string' || typeof refId !== 'string') return;
  activeKeys.add(`${origin}:${refId}`);
  if (origin in indexedByOrigin) indexedByOrigin[origin as ProjectHistoryOrigin]++;
}

function summarizeActiveSources(sources: readonly KnowledgeSourceEntity[]) {
  const activeKeys = new Set<string>();
  const indexedByOrigin = zeroOriginCounts();
  let readySources = 0;
  let staleSources = 0;
  let totalChunks = 0;
  let lastUpdatedMs = 0;

  for (const source of sources) {
    recordSourceOrigin(source, activeKeys, indexedByOrigin);
    if (source.status === KnowledgeSourceStatus.READY) readySources++;
    if (source.status === KnowledgeSourceStatus.STALE) staleSources++;
    totalChunks += source.chunkCount ?? 0;
    const updatedMs = source.updatedAt ? new Date(source.updatedAt).getTime() : 0;
    if (updatedMs > lastUpdatedMs) lastUpdatedMs = updatedMs;
  }
  return { activeKeys, indexedByOrigin, readySources, staleSources, totalChunks, lastUpdatedMs };
}

function buildOriginStatusMap(
  indexedByOrigin: Record<ProjectHistoryOrigin, number>,
  pendingByOrigin: Record<ProjectHistoryOrigin, number>,
): Record<ProjectHistoryOrigin, ProjectIndexOriginStatus> {
  return Object.fromEntries(
    ALL_PROJECT_HISTORY_ORIGINS.map((origin) => [
      origin,
      { indexed: indexedByOrigin[origin], pending: pendingByOrigin[origin], total: indexedByOrigin[origin] + pendingByOrigin[origin] },
    ]),
  ) as Record<ProjectHistoryOrigin, ProjectIndexOriginStatus>;
}

/**
 * Ingests a project's built-in Project Index (`.agents`, conversations, tasks, facts/memories, and
 * chronicles/history) into its private default store as derived TEXT sources. Idempotent: sources
 * are keyed by `metadata.origin` + `metadata.sourceRefId` and deduplicated by content hash.
 */
@Injectable()
export class IngestProjectHistoryUseCase {
  constructor(
    @InjectPinoLogger(IngestProjectHistoryUseCase.name) private readonly logger: PinoLogger,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ensureDefaultLab: EnsureProjectDefaultKnowledgeLabService,
    private readonly addSource: AddKnowledgeSourceUseCase,
    private readonly processSource: ProcessKnowledgeSourceUseCase,
    private readonly sourceRepository: KnowledgeSourceRepository,
    @Optional() private readonly removeSource?: RemoveKnowledgeSourceUseCase,
    @Optional() private readonly embeddings?: LocalEmbeddingProviderService,
    @Optional() private readonly vectorStore?: KnowledgeVectorStoreService,
  ) {}

  async execute(input: IngestProjectHistoryInput): Promise<IngestProjectHistoryResult> {
    const origins = input.origins?.length ? input.origins : [...ALL_PROJECT_HISTORY_ORIGINS];
    const labId = await this.ensureDefaultLab.ensureForProject(input.projectId);
    const items = await collectItemsByOrigin(this.dataSource, input.projectId, origins, input.onlyRefId);
    const { created, updated, skipped, toProcess } = await this.reconcileDerivedSources(labId, items, {
      origins,
      onlyRefId: input.onlyRefId,
      forceReprocessStale: input.forceReprocessStale !== false,
    });

    let processed = 0;
    for (const sourceId of toProcess) {
      try {
        await this.processSource.execute(sourceId);
        processed++;
      } catch (error) {
        this.logger.warn(`Failed to process derived source ${sourceId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.logger.info(`Ingested project ${input.projectId} index into ${labId}: +${created} ~${updated} =${skipped} (processed ${processed})`);
    return { labId, created, updated, skipped, processed };
  }

  private async upsertDerivedItem(
    labId: UUID,
    item: DerivedProjectIndexItem,
    current: ExistingDerivedRecord | undefined,
    forceReprocessStale: boolean,
  ): Promise<{ outcome: 'created' | 'updated' | 'skipped'; sourceId?: UUID }> {
    const content = item.content.slice(0, MAX_DERIVED_CHARS);
    const hash = this.computeHash(content);
    if (!current) {
      const source = await this.addSource.execute({
        labId,
        sourceType: KnowledgeSourceType.TEXT,
        name: item.name,
        content,
        metadata: { origin: item.origin, sourceRefId: item.refId, derived: true },
      });
      return { outcome: 'created', sourceId: source.id as UUID };
    }
    if (current.contentHash === hash && current.status !== KnowledgeSourceStatus.DISABLED) {
      if (forceReprocessStale && current.status === KnowledgeSourceStatus.STALE) {
        return { outcome: 'updated', sourceId: current.id };
      }
      return { outcome: 'skipped' };
    }
    await this.sourceRepository.update(current.id, { name: item.name, content, status: KnowledgeSourceStatus.PENDING });
    return { outcome: 'updated', sourceId: current.id };
  }

  private async disableRemovedSources(
    byKey: ReadonlyMap<string, ExistingDerivedRecord>,
    origins: readonly ProjectHistoryOrigin[],
    activeKeys: ReadonlySet<string>,
  ) {
    if (!this.removeSource) return;
    const originSet = new Set<string>(origins);
    for (const [key, entry] of byKey.entries()) {
      if (!originSet.has(entry.origin) || activeKeys.has(key) || entry.status === KnowledgeSourceStatus.DISABLED) continue;
      await this.removeSource.execute(entry.id).catch((error) => {
        this.logger.warn(`Failed to disable deleted Project Index source ${entry.id}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  }

  private async reconcileDerivedSources(
    labId: UUID,
    items: DerivedProjectIndexItem[],
    options: { origins: readonly ProjectHistoryOrigin[]; onlyRefId?: string; forceReprocessStale: boolean },
  ): Promise<{ created: number; updated: number; skipped: number; toProcess: UUID[] }> {
    const byKey = indexExistingSources(await this.sourceRepository.findByLabId(labId));
    const activeKeys = new Set<string>();
    const counts = { created: 0, updated: 0, skipped: 0 };
    const toProcess: UUID[] = [];

    for (const item of items) {
      const key = `${item.origin}:${item.refId}`;
      activeKeys.add(key);
      const result = await this.upsertDerivedItem(labId, item, byKey.get(key), options.forceReprocessStale);
      counts[result.outcome]++;
      if (result.sourceId) toProcess.push(result.sourceId);
    }

    if (!options.onlyRefId) await this.disableRemovedSources(byKey, options.origins, activeKeys);
    return { ...counts, toProcess };
  }

  async autoIngestConversationIfEnabled(projectId: UUID, conversationId: string): Promise<void> {
    const labId = await this.ensureDefaultLab.findDefaultLabId(projectId);
    if (!labId) return;
    const rows = (await this.dataSource.query('SELECT autoIngestConversations AS enabled FROM knowledge_lab_entity WHERE id = ? LIMIT 1', [labId])) as Array<{
      enabled: unknown;
    }>;
    const enabled = rows[0]?.enabled === true || rows[0]?.enabled === 1 || rows[0]?.enabled === '1';
    if (!enabled) return;
    await this.execute({ projectId, origins: ['conversation'], onlyRefId: conversationId });
  }

  async listPending(projectId: UUID, origins?: ProjectHistoryOrigin[]): Promise<Record<ProjectHistoryOrigin, number>> {
    const selected = origins?.length ? origins : [...ALL_PROJECT_HISTORY_ORIGINS];
    const labId = await this.ensureDefaultLab.findDefaultLabId(projectId);
    const activeSources = (labId ? await this.sourceRepository.findByLabId(labId) : []).filter((s) => s.status !== KnowledgeSourceStatus.DISABLED);
    const { activeKeys } = summarizeActiveSources(activeSources);
    const counts = zeroOriginCounts();
    for (const item of await collectItemsByOrigin(this.dataSource, projectId, selected)) {
      if (!activeKeys.has(`${item.origin}:${item.refId}`)) counts[item.origin]++;
    }
    return counts;
  }

  private async readLabFlags(labId: UUID | null): Promise<{ enabled: boolean; autoIngestConversations: boolean }> {
    if (!labId) return { enabled: true, autoIngestConversations: false };
    const rows = (await this.dataSource.query('SELECT status, autoIngestConversations FROM knowledge_lab_entity WHERE id = ? LIMIT 1', [labId])) as Array<{
      status: string;
      autoIngestConversations: unknown;
    }>;
    const row = rows[0];
    if (!row) return { enabled: true, autoIngestConversations: false };
    return {
      enabled: row.status === 'active',
      autoIngestConversations: row.autoIngestConversations === true || row.autoIngestConversations === 1 || row.autoIngestConversations === '1',
    };
  }

  private async readEmbeddingMeta(): Promise<{
    retrievalMode: 'hybrid' | 'lexical';
    embeddingModel: string | null;
    embeddingProvider: string | null;
    embeddingDimension: number | null;
  }> {
    const [effective, vector] = await Promise.all([this.embeddings?.getEffectiveConfig().catch(() => null), this.vectorStore?.getConfig().catch(() => null)]);
    return {
      retrievalMode: effective?.model ? 'hybrid' : 'lexical',
      embeddingModel: effective?.model ?? null,
      embeddingProvider: effective?.providerName ?? null,
      embeddingDimension: vector?.dimension ?? null,
    };
  }

  async getStatus(projectId: UUID): Promise<ProjectIndexStatusResult> {
    const labId = await this.ensureDefaultLab.findDefaultLabId(projectId);
    const [flags, rawSources, availableItems, embeddingMeta] = await Promise.all([
      this.readLabFlags(labId),
      labId ? this.sourceRepository.findByLabId(labId) : Promise.resolve([]),
      collectItemsByOrigin(this.dataSource, projectId, ALL_PROJECT_HISTORY_ORIGINS),
      this.readEmbeddingMeta(),
    ]);
    const activeSources = rawSources.filter((s) => s.status !== KnowledgeSourceStatus.DISABLED);
    const summary = summarizeActiveSources(activeSources);
    const pendingByOrigin = zeroOriginCounts();
    for (const item of availableItems) {
      if (!summary.activeKeys.has(`${item.origin}:${item.refId}`)) pendingByOrigin[item.origin]++;
    }
    return {
      labId,
      ...flags,
      totalSources: activeSources.length,
      readySources: summary.readySources,
      staleSources: summary.staleSources,
      totalChunks: summary.totalChunks,
      lastIndexedAt: summary.lastUpdatedMs > 0 ? new Date(summary.lastUpdatedMs).toISOString() : null,
      byOrigin: buildOriginStatusMap(summary.indexedByOrigin, pendingByOrigin),
      ...embeddingMeta,
    };
  }

  private computeHash(content: string): string {
    const hasher = new Bun.CryptoHasher('sha256');
    hasher.update(content);
    return hasher.digest('hex');
  }
}
