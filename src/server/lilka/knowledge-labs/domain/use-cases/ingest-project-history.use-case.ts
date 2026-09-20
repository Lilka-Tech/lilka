import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceRepository } from '../repositories/knowledge-source.repository';
import { EnsureProjectDefaultKnowledgeLabService } from '../services/ensure-project-default-knowledge-lab.service';
import { AddKnowledgeSourceUseCase } from './add-knowledge-source.use-case';
import { ProcessKnowledgeSourceUseCase } from './process-knowledge-source.use-case';

/** Origin marker stored on derived sources, distinguishing project-history sources from documents. */
export type ProjectHistoryOrigin = 'conversation' | 'chronicle' | 'memory';

export interface IngestProjectHistoryInput {
  projectId: UUID;
  /** Which origins to ingest. Defaults to all three. */
  origins?: ProjectHistoryOrigin[];
  /** Ingest a single item only (used by the automatic post-chat hook). */
  onlyRefId?: string;
}

export interface IngestProjectHistoryResult {
  labId: UUID;
  created: number;
  updated: number;
  skipped: number;
  processed: number;
}

interface DerivedItem {
  origin: ProjectHistoryOrigin;
  refId: string;
  name: string;
  content: string;
}

/** Chars over which we truncate a single derived source to protect the ingestion budget. */
const MAX_DERIVED_CHARS = 200_000;

/**
 * Ingests a project's own conversations, chronicles and memories into its default Knowledge Lab as
 * derived TEXT sources. Idempotent: sources are keyed by `metadata.origin` + `metadata.sourceRefId`
 * and deduplicated by content hash, so re-running only creates new sources or refreshes changed
 * ones — never duplicates. This is the single mechanism behind both the manual "ingest pending"
 * button and the optional automatic post-chat hook.
 *
 * Boundary: chronicles are local-only derived artifacts; only their summary/entries are ingested,
 * never Harness snapshots.
 */
@Injectable()
export class IngestProjectHistoryUseCase {
  constructor(
    @InjectPinoLogger(IngestProjectHistoryUseCase.name)
    private readonly logger: PinoLogger,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ensureDefaultLab: EnsureProjectDefaultKnowledgeLabService,
    private readonly addSource: AddKnowledgeSourceUseCase,
    private readonly processSource: ProcessKnowledgeSourceUseCase,
    private readonly sourceRepository: KnowledgeSourceRepository,
  ) {}

  async execute(input: IngestProjectHistoryInput): Promise<IngestProjectHistoryResult> {
    const origins = input.origins ?? ['conversation', 'chronicle', 'memory'];
    const labId = await this.ensureDefaultLab.ensureForProject(input.projectId);

    const items: DerivedItem[] = [];
    if (origins.includes('conversation')) items.push(...(await this.collectConversations(input.projectId, input.onlyRefId)));
    if (origins.includes('chronicle')) items.push(...(await this.collectChronicles(input.projectId, input.onlyRefId)));
    if (origins.includes('memory')) items.push(...(await this.collectMemories(input.projectId, input.onlyRefId)));

    const { created, updated, skipped, toProcess } = await this.reconcileDerivedSources(labId, items);

    let processed = 0;
    for (const sourceId of toProcess) {
      try {
        await this.processSource.execute(sourceId);
        processed++;
      } catch (error) {
        // Non-fatal: an individual item that fails to process leaves the source in a retryable
        // state and must not abort ingestion of the rest.
        this.logger.warn(`Failed to process derived source ${sourceId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    this.logger.info(`Ingested project ${input.projectId} history into lab ${labId}: +${created} ~${updated} =${skipped} (processed ${processed})`);
    return { labId, created, updated, skipped, processed };
  }

  /**
   * Reconciles the collected history items against the lab's existing derived sources: creates new
   * TEXT sources, refreshes changed ones (by content hash), and skips unchanged ones. Returns the
   * counts and the source ids that need (re)processing.
   */
  private async reconcileDerivedSources(labId: UUID, items: DerivedItem[]): Promise<{ created: number; updated: number; skipped: number; toProcess: UUID[] }> {
    const existing = await this.sourceRepository.findByLabId(labId);
    const byKey = new Map<string, { id: UUID; contentHash: string | null }>();
    for (const source of existing) {
      const origin = source.metadata?.origin;
      const refId = source.metadata?.sourceRefId;
      if (typeof origin === 'string' && typeof refId === 'string') {
        byKey.set(`${origin}:${refId}`, { id: source.id, contentHash: source.contentHash ?? null });
      }
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const toProcess: UUID[] = [];
    for (const item of items) {
      const content = item.content.slice(0, MAX_DERIVED_CHARS);
      const hash = this.computeHash(content);
      const current = byKey.get(`${item.origin}:${item.refId}`);
      if (!current) {
        const source = await this.addSource.execute({
          labId,
          sourceType: KnowledgeSourceType.TEXT,
          name: item.name,
          content,
          metadata: { origin: item.origin, sourceRefId: item.refId, derived: true },
        });
        created++;
        toProcess.push(source.id as UUID);
      } else if (current.contentHash === hash) {
        skipped++;
      } else {
        // Content changed: refresh the source so processing publishes a new version.
        await this.sourceRepository.update(current.id, { content, status: KnowledgeSourceStatus.PENDING });
        updated++;
        toProcess.push(current.id);
      }
    }
    return { created, updated, skipped, toProcess };
  }

  /**
   * Auto-ingests a single conversation into the default lab, but only when the project's default lab
   * has `autoIngestConversations` enabled. Safe to call opportunistically after post-chat memory
   * extraction; idempotent via the same dedup as the manual path.
   */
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

  /** Lists project-history refs that have not yet been ingested into the default lab. */
  async listPending(projectId: UUID, origins?: ProjectHistoryOrigin[]): Promise<Record<ProjectHistoryOrigin, number>> {
    const selected = origins ?? ['conversation', 'chronicle', 'memory'];
    const labId = await this.ensureDefaultLab.findDefaultLabId(projectId);
    const existing = labId ? await this.sourceRepository.findByLabId(labId) : [];
    const ingestedKeys = new Set(
      existing
        .map((source) => {
          const origin = source.metadata?.origin;
          const refId = source.metadata?.sourceRefId;
          return typeof origin === 'string' && typeof refId === 'string' ? `${origin}:${refId}` : null;
        })
        .filter((key): key is string => key !== null),
    );

    const counts: Record<ProjectHistoryOrigin, number> = { conversation: 0, chronicle: 0, memory: 0 };
    if (selected.includes('conversation')) {
      const rows = (await this.dataSource.query('SELECT id FROM conversation_entity WHERE projectId = ?', [projectId])) as Array<{ id: string }>;
      counts.conversation = rows.filter((row) => !ingestedKeys.has(`conversation:${row.id}`)).length;
    }
    if (selected.includes('chronicle')) {
      const rows = (await this.dataSource.query("SELECT id FROM chronicle_entity WHERE scopeType = 'project' AND scopeId = ?", [projectId])) as Array<{
        id: string;
      }>;
      counts.chronicle = rows.filter((row) => !ingestedKeys.has(`chronicle:${row.id}`)).length;
    }
    if (selected.includes('memory')) {
      const rows = await this.collectMemories(projectId);
      counts.memory = rows.filter((row) => !ingestedKeys.has(`memory:${row.refId}`)).length;
    }
    return counts;
  }

  private async collectConversations(projectId: UUID, onlyRefId?: string): Promise<DerivedItem[]> {
    const conversations = (await this.dataSource.query(
      `SELECT id, title FROM conversation_entity WHERE projectId = ?${onlyRefId ? ' AND id = ?' : ''}`,
      onlyRefId ? [projectId, onlyRefId] : [projectId],
    )) as Array<{ id: string; title: string | null }>;

    const items: DerivedItem[] = [];
    for (const conversation of conversations) {
      const messages = (await this.dataSource.query(
        'SELECT role, content, createdAt FROM message_entity WHERE conversationId = ? AND (contextExcluded IS NULL OR contextExcluded = 0) ORDER BY createdAt ASC',
        [conversation.id],
      )) as Array<{ role: string; content: unknown; createdAt: string }>;
      if (messages.length === 0) continue;
      const transcript = messages
        .map((message) => `### ${message.role}\n${this.messageText(message.content)}`)
        .filter((block) => block.trim().length > 0)
        .join('\n\n');
      if (!transcript.trim()) continue;
      const title = conversation.title?.trim() || 'Conversation';
      items.push({
        origin: 'conversation',
        refId: conversation.id,
        name: `Conversation: ${title}`,
        content: `# ${title}\n\n${transcript}`,
      });
    }
    return items;
  }

  private async collectChronicles(projectId: UUID, onlyRefId?: string): Promise<DerivedItem[]> {
    const rows = (await this.dataSource.query(
      `SELECT id, localDate, summary, entries FROM chronicle_entity WHERE scopeType = 'project' AND scopeId = ?${onlyRefId ? ' AND id = ?' : ''}`,
      onlyRefId ? [projectId, onlyRefId] : [projectId],
    )) as Array<{ id: string; localDate: string; summary: string; entries: unknown }>;

    const items: DerivedItem[] = [];
    for (const row of rows) {
      const entries = this.parseJson(row.entries);
      const entryText = Array.isArray(entries)
        ? entries
            .map((entry) => (entry && typeof entry === 'object' && 'text' in entry ? String((entry as { text: unknown }).text ?? '') : String(entry)))
            .filter((text) => text.trim().length > 0)
            .join('\n')
        : '';
      const content = [`# Chronicle ${row.localDate}`, row.summary?.trim() ?? '', entryText].filter((part) => part.trim().length > 0).join('\n\n');
      if (content.trim()) items.push({ origin: 'chronicle', refId: row.id, name: `Chronicle: ${row.localDate}`, content });
    }
    return items;
  }

  private async collectMemories(projectId: UUID, onlyRefId?: string): Promise<DerivedItem[]> {
    // Memory curation writes are the durable, directly-queryable representation of project memory.
    // We ingest completed, unsuperseded project-scoped writes so the lab reflects extracted memory
    // without depending on the runtime MCP gateway. Historical/superseded writes are excluded.
    const tableExists = (await this.dataSource.query(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_curation_write_entity' LIMIT 1",
    )) as unknown[];
    if (tableExists.length === 0) return [];
    let rows: Array<{ id: string; operation: string; request: unknown; result: unknown }>;
    try {
      rows = (await this.dataSource.query(
        `SELECT id, operation, request, result FROM memory_curation_write_entity
         WHERE scopeType = 'project' AND scopeId = ? AND status = 'completed' AND supersededByBatchId IS NULL${onlyRefId ? ' AND id = ?' : ''}`,
        onlyRefId ? [projectId, onlyRefId] : [projectId],
      )) as typeof rows;
    } catch {
      return [];
    }
    const items: DerivedItem[] = [];
    for (const row of rows) {
      const request = this.parseJson(row.request);
      const result = this.parseJson(row.result);
      const text = [this.messageText(request), this.messageText(result)].filter((part) => part.trim().length > 0).join('\n\n');
      if (text.trim())
        items.push({ origin: 'memory', refId: row.id, name: `Memory: ${row.operation} ${row.id.slice(0, 8)}`, content: `# Project memory\n\n${text}` });
    }
    return items;
  }

  private messageText(content: unknown): string {
    const value = typeof content === 'string' ? this.tryParse(content) : content;
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      return value
        .map((part) => {
          if (part && typeof part === 'object' && 'text' in part) return String((part as { text: unknown }).text ?? '');
          if (typeof part === 'string') return part;
          return '';
        })
        .filter((text) => text.trim().length > 0)
        .join('\n');
    }
    if (value && typeof value === 'object') return JSON.stringify(value);
    return String(value ?? '');
  }

  private tryParse(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  private parseJson(value: unknown): unknown {
    if (value === null || value === undefined) return null;
    if (typeof value === 'object') return value;
    try {
      return JSON.parse(String(value));
    } catch {
      return null;
    }
  }

  private computeHash(content: string): string {
    const hasher = new Bun.CryptoHasher('sha256');
    hasher.update(content);
    return hasher.digest('hex');
  }
}
