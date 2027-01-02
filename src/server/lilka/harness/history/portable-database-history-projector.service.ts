import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { resolveUniqueSlug, toDotAgentsSlug, toTitleSlug, type ZedMessageFormatInput } from '@/server/shared/dotagents';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '../portable-resources/portable-configuration-import.service';
import { PortableResourcePaths } from '../portable-resources/portable-resource.paths';
import { PortableHistoryProjectionService } from './portable-history-projection.service';
import { type PortableTaskComment, parsePortableConversationMarkdown, parsePortableTaskMarkdown } from './portable-zed-history.codec';

const PAGE_SIZE = 250;
const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled'] as const;

type Row = Record<string, unknown>;

const stableId = (value: string): string => (value.includes(':') ? value.slice(value.indexOf(':') + 1) : value).toLocaleLowerCase();

/**
 * Projects conversations and terminal agency tasks directly as pure Zed Markdown
 * files under `.agents/agents/{slug}/conversations/{slug}.md` and
 * `.agents/agencies/{slug}/tasks/{slug}.md`. Zero `.ndjson`, zero `.lock`, zero traces.
 */
@Injectable()
export class PortableDatabaseHistoryProjector {
  constructor(
    private readonly dataSource: DataSource,
    private readonly projection: PortableHistoryProjectionService,
    private readonly filesystem: PortableFilesystem,
    private readonly configurationImport: PortableConfigurationImportService,
  ) {}

  async projectProject(portableRoot: string, projectId: string): Promise<{ conversations: number; tasks: number; records: number }> {
    const mappings = (await this.dataSource
      .query('SELECT entityType, localId, harnessRef FROM project_sync_mapping_entity WHERE projectId = ?', [projectId])
      .catch(() => [])) as Array<{ entityType: string; localId: string; harnessRef: string }>;
    const reference = (type: string, id: unknown): string | undefined =>
      typeof id === 'string' && id
        ? (mappings.find((mapping) => mapping.entityType === type && mapping.localId === id)?.harnessRef ?? `${type}:${id}`)
        : undefined;

    const { agentSlugs, agencySlugs } = await this.resolveOwnerSlugs(portableRoot, projectId, reference);
    const existingConversationPaths = await this.indexExistingHistoryById(portableRoot, 'conversation');
    const existingTaskPaths = await this.indexExistingHistoryById(portableRoot, 'task');

    let conversations = 0;
    let tasks = 0;
    let records = 0;

    const usedConversationSlugsByBucket = new Map<string, Set<string>>();
    const activeConversationPaths = new Set<string>();

    const hasSettledColumn = await this.hasColumn('conversation_entity', 'settled');
    const conversationSelect = hasSettledColumn
      ? 'SELECT id, title, kind, surface, targetId, parentConversationId, parentHistoryAccess, isSubagent, userControlled, archived, settled, createdAt, updatedAt FROM conversation_entity WHERE projectId = ? ORDER BY createdAt, id'
      : 'SELECT id, title, kind, surface, targetId, parentConversationId, parentHistoryAccess, isSubagent, userControlled, archived, createdAt, updatedAt FROM conversation_entity WHERE projectId = ? ORDER BY createdAt, id';

    for await (const conversation of this.pages(conversationSelect, [projectId])) {
      const id = this.string(conversation.id);
      const title = this.optionalString(conversation.title) ?? 'Conversation';
      const kind = this.optionalString(conversation.kind) ?? 'agent';
      const targetId = this.optionalString(conversation.targetId);
      const targetKey = targetId ? stableId(reference(kind, targetId) ?? targetId) : null;

      let bucketKey = 'conversations';
      let ownerKind: 'agent' | 'agency' | 'fallback' = 'fallback';
      let ownerSlug = '';
      if (kind === 'agent' && targetKey && agentSlugs.has(targetKey)) {
        ownerKind = 'agent';
        ownerSlug = agentSlugs.get(targetKey)!;
        bucketKey = `agents/${ownerSlug}/conversations`;
      } else if (kind === 'agency' && targetKey && agencySlugs.has(targetKey)) {
        ownerKind = 'agency';
        ownerSlug = agencySlugs.get(targetKey)!;
        bucketKey = `lines/${ownerSlug}/conversations`;
      }

      const used = usedConversationSlugsByBucket.get(bucketKey) ?? new Set<string>();
      usedConversationSlugsByBucket.set(bucketKey, used);
      const slug = resolveUniqueSlug(toTitleSlug(title, id.slice(0, 8)), used);
      used.add(slug);

      const relativePath =
        ownerKind === 'agent'
          ? PortableResourcePaths.agentConversation(ownerSlug, slug)
          : ownerKind === 'agency'
            ? PortableResourcePaths.lineConversation(ownerSlug, slug)
            : PortableResourcePaths.fallbackConversation(slug);

      const messages: ZedMessageFormatInput[] = [];
      for await (const message of this.pages(
        `SELECT id, authorName, role, content, streamParts, lifecycleStatus, createdAt FROM message_entity WHERE conversationId = ? AND (lifecycleStatus IS NULL OR lifecycleStatus IN ('completed', 'failed', 'cancelled')) ORDER BY createdAt, id`,
        [id],
      )) {
        messages.push({
          role: this.string(message.role),
          content: this.normalizeMessageContent(this.json(message.content)),
          streamParts: this.visibleParts(this.json(message.streamParts)),
          lifecycle: this.optionalString(message.lifecycleStatus) ?? 'completed',
          author: this.optionalString(message.authorName) ?? null,
        });
        records += 1;
      }

      const previousPath = existingConversationPaths.get(id.toLocaleLowerCase());
      if (previousPath && previousPath !== relativePath) {
        await this.projection.removeFile(portableRoot, previousPath);
      }

      await this.projection.writeConversationMarkdown(portableRoot, relativePath, {
        metadata: {
          id,
          title,
          surface: this.optionalString(conversation.surface) ?? 'chat',
          archived: Boolean(conversation.archived),
          settled: Boolean(conversation.settled),
          parentConversationId: this.optionalString(conversation.parentConversationId) ?? null,
          parentHistoryAccess: conversation.parentHistoryAccess == null ? true : Boolean(conversation.parentHistoryAccess),
          isSubagent: Boolean(conversation.isSubagent),
          userControlled: Boolean(conversation.userControlled),
          createdAt: this.date(conversation.createdAt),
          updatedAt: this.date(conversation.updatedAt),
        },
        messages,
      });
      activeConversationPaths.add(relativePath);
      conversations += 1;
    }

    const usedTaskSlugsByAgency = new Map<string, Set<string>>();
    const hasMessageTaskIdColumn = await this.hasColumn('message_entity', 'taskId');

    for await (const task of this.pages(
      `SELECT id, agencyId, input, output, status, stepExecutions, createdAt, updatedAt, spawnedByTaskId FROM task_entity WHERE projectId = ? AND agencyId IS NOT NULL AND status IN (${TERMINAL_STATUSES.map(() => '?').join(',')}) ORDER BY createdAt, id`,
      [projectId, ...TERMINAL_STATUSES],
    )) {
      const id = this.string(task.id);
      const rawAgencyId = this.string(task.agencyId);
      const agencyKey = stableId(reference('agency', rawAgencyId) ?? rawAgencyId);
      const agencySlug = agencySlugs.get(agencyKey) ?? toDotAgentsSlug(agencyKey, 80, agencyKey);

      const request = this.optionalString(task.input) ?? '';
      const title = toTitleSlug(request, id.slice(0, 8));
      const used = usedTaskSlugsByAgency.get(agencySlug) ?? new Set<string>();
      usedTaskSlugsByAgency.set(agencySlug, used);
      const slug = resolveUniqueSlug(title, used);
      used.add(slug);

      const relativePath = PortableResourcePaths.lineTask(agencySlug, slug);

      const messages: ZedMessageFormatInput[] = [];
      const stationLabelByStepId = new Map<string, string>();
      const rawStepExecutions = this.json(task.stepExecutions);
      if (Array.isArray(rawStepExecutions)) {
        const stepNameById = new Map<string, string>();
        for (const rec of rawStepExecutions) {
          if (rec && typeof rec === 'object' && typeof (rec as Record<string, unknown>).stepId === 'string') {
            const stepId = String((rec as Record<string, unknown>).stepId);
            const stepName = typeof (rec as Record<string, unknown>).stepName === 'string' ? String((rec as Record<string, unknown>).stepName).trim() : '';
            if (stepName) stepNameById.set(stepId, stepName);
          }
        }
        for (const rec of rawStepExecutions) {
          if (!rec || typeof rec !== 'object') continue;
          const record = rec as Record<string, unknown>;
          const stepId = typeof record.stepId === 'string' ? record.stepId : null;
          const stepName = typeof record.stepName === 'string' ? record.stepName.trim() : '';
          if (!stepId || !stepName) continue;
          const parentStepId = typeof record.parentStepId === 'string' ? record.parentStepId : null;
          const invocationPath = Array.isArray(record.invocationPath) ? (record.invocationPath as Array<Record<string, unknown>>) : [];
          const wrapperName = typeof invocationPath.at(-1)?.wrapperStepName === 'string' ? String(invocationPath.at(-1)?.wrapperStepName).trim() : '';
          if (parentStepId && stepNameById.has(parentStepId)) {
            stationLabelByStepId.set(stepId, `${stepNameById.get(parentStepId)} / ${stepName}`);
          } else if (wrapperName) {
            stationLabelByStepId.set(stepId, `${wrapperName} / ${stepName}`);
          } else {
            stationLabelByStepId.set(stepId, stepName);
          }
        }
      }
      if (hasMessageTaskIdColumn) {
        for await (const message of this.pages(
          `SELECT id, authorName, role, content, streamParts, stepId, lifecycleStatus, createdAt FROM message_entity WHERE taskId = ? AND (lifecycleStatus IS NULL OR lifecycleStatus IN ('completed', 'failed', 'cancelled')) ORDER BY createdAt, id`,
          [id],
        )) {
          const stepId = this.optionalString(message.stepId);
          messages.push({
            role: this.string(message.role),
            content: this.normalizeMessageContent(this.json(message.content)),
            streamParts: this.visibleParts(this.json(message.streamParts)),
            lifecycle: this.optionalString(message.lifecycleStatus) ?? 'completed',
            author: this.optionalString(message.authorName) ?? null,
            ...(stepId && stationLabelByStepId.has(stepId) ? { station: stationLabelByStepId.get(stepId) } : {}),
          });
          records += 1;
        }
      }

      const comments: PortableTaskComment[] = [];
      for await (const comment of this.pages(
        'SELECT id, authorType, authorId, authorName, body, stepId, createdAt FROM task_comment_entity WHERE taskId = ? ORDER BY createdAt, id',
        [id],
      )) {
        const authorType = comment.authorType === 'agent' ? 'agent' : comment.authorType === 'system' ? 'system' : 'user';
        comments.push({
          authorType,
          authorName: this.optionalString(comment.authorName) ?? null,
          authorRef:
            authorType === 'agent'
              ? (reference('agent', comment.authorId) ?? this.optionalString(comment.authorId) ?? null)
              : (this.optionalString(comment.authorId) ?? null),
          stepRef: reference('step', comment.stepId) ?? this.optionalString(comment.stepId) ?? null,
          body: this.optionalString(comment.body) ?? '',
          createdAt: this.date(comment.createdAt),
        });
        records += 1;
      }

      const previousPath = existingTaskPaths.get(id.toLocaleLowerCase());
      if (previousPath && previousPath !== relativePath) {
        await this.projection.removeFile(portableRoot, previousPath);
      }

      const headingTitle =
        request
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean)
          ?.slice(0, 80) ?? `Task ${id.slice(0, 8)}`;

      await this.projection.writeTaskMarkdown(portableRoot, relativePath, {
        metadata: {
          id,
          status: this.string(task.status) as 'completed' | 'failed' | 'cancelled',
          startedAt: this.date(task.createdAt),
          finishedAt: this.date(task.updatedAt),
          parentTaskId: this.optionalString(task.spawnedByTaskId) ?? null,
        },
        title: headingTitle,
        request,
        output: this.optionalString(task.output) ?? null,
        messages,
        comments,
      });
      tasks += 1;
    }

    return { conversations, tasks, records };
  }

  private async resolveOwnerSlugs(
    portableRoot: string,
    projectId: string,
    reference: (type: string, id: unknown) => string | undefined,
  ): Promise<{ agentSlugs: Map<string, string>; agencySlugs: Map<string, string> }> {
    const agentSlugs = new Map<string, string>();
    const agencySlugs = new Map<string, string>();

    const onDisk = await this.configurationImport.inspect(portableRoot).catch(() => []);
    for (const item of onDisk) {
      if (item.kind === 'agent') agentSlugs.set(item.id.toLocaleLowerCase(), item.slug);
      else if (item.kind === 'agency') agencySlugs.set(item.id.toLocaleLowerCase(), item.slug);
    }

    const usedAgents = new Set(agentSlugs.values());
    const dbAgents = (await this.dataSource
      .query(
        'SELECT id, name FROM agent_entity WHERE scopeProjectId = ? OR id IN (SELECT DISTINCT targetId FROM conversation_entity WHERE projectId = ? AND targetId IS NOT NULL) ORDER BY id',
        [projectId, projectId],
      )
      .catch(() => [])) as Array<{ id: string; name: string }>;
    for (const agent of dbAgents) {
      const key = stableId(reference('agent', agent.id) ?? agent.id);
      if (agentSlugs.has(key)) continue;
      const slug = resolveUniqueSlug(toDotAgentsSlug(agent.name, 80, key), usedAgents);
      usedAgents.add(slug);
      agentSlugs.set(key, slug);
      agentSlugs.set(agent.id.toLocaleLowerCase(), slug);
    }

    const usedAgencies = new Set(agencySlugs.values());
    const dbAgencies = (await this.dataSource
      .query(
        'SELECT id, name FROM agency_entity WHERE projectId = ? OR id IN (SELECT DISTINCT agencyId FROM task_entity WHERE projectId = ? AND agencyId IS NOT NULL) ORDER BY id',
        [projectId, projectId],
      )
      .catch(() => [])) as Array<{ id: string; name: string }>;
    for (const agency of dbAgencies) {
      const key = stableId(reference('agency', agency.id) ?? agency.id);
      if (agencySlugs.has(key)) continue;
      const slug = resolveUniqueSlug(toDotAgentsSlug(agency.name, 80, key), usedAgencies);
      usedAgencies.add(slug);
      agencySlugs.set(key, slug);
      agencySlugs.set(agency.id.toLocaleLowerCase(), slug);
    }

    return { agentSlugs, agencySlugs };
  }

  private async indexExistingHistoryById(portableRoot: string, kind: 'conversation' | 'task'): Promise<Map<string, string>> {
    const index = new Map<string, string>();
    const dirs = kind === 'conversation' ? ['agents', 'lines', 'conversations'] : ['lines'];
    for (const dir of dirs) {
      const files = await this.filesystem.list(portableRoot, dir).catch(() => []);
      for (const path of files) {
        const matches =
          kind === 'conversation'
            ? /^agents\/[^/]+\/conversations\/[^/]+\.md$/.test(path) ||
              /^lines\/[^/]+\/conversations\/[^/]+\.md$/.test(path) ||
              /^conversations\/[^/]+\.md$/.test(path)
            : /^lines\/[^/]+\/tasks\/[^/]+\.md$/.test(path);
        if (!matches) continue;
        try {
          const source = await this.filesystem.readText(portableRoot, path);
          const id =
            kind === 'conversation'
              ? parsePortableConversationMarkdown(source, { fallbackIdSeed: path }).metadata.id
              : parsePortableTaskMarkdown(source, { fallbackIdSeed: path }).metadata.id;
          index.set(id.toLocaleLowerCase(), path);
        } catch {
          // Ignore malformed files while building rename lookup.
        }
      }
    }
    return index;
  }

  private async hasColumn(table: string, column: string): Promise<boolean> {
    const columns = (await this.dataSource.query(`PRAGMA table_info(${table})`).catch(() => [])) as Array<{ name?: string }>;
    return columns.some((item) => item.name === column);
  }

  private async *pages(sql: string, parameters: unknown[]): AsyncGenerator<Row> {
    let offset = 0;
    while (true) {
      const rows = (await this.dataSource.query(`${sql} LIMIT ? OFFSET ?`, [...parameters, PAGE_SIZE, offset])) as Row[];
      for (const row of rows) yield row;
      if (rows.length < PAGE_SIZE) return;
      offset += rows.length;
    }
  }

  private json(value: unknown): unknown {
    if (typeof value !== 'string') return value ?? null;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  private normalizeMessageContent(value: unknown): string | Array<Record<string, unknown>> {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      return value.filter((part): part is Record<string, unknown> => Boolean(part) && typeof part === 'object');
    }
    return value == null ? '' : String(value);
  }

  private visibleParts(value: unknown): Array<Record<string, unknown>> | null {
    if (!Array.isArray(value)) return null;
    const filtered = value.filter((part): part is Record<string, unknown> => {
      if (!part || typeof part !== 'object') return false;
      const type = String((part as Record<string, unknown>).type ?? '');
      return !/(?:provider|raw|authorization)/i.test(type);
    });
    return filtered.length ? filtered : null;
  }

  private string(value: unknown): string {
    if (typeof value !== 'string' || !value.length) throw new Error('Portable history database row is missing a required string');
    return value;
  }

  private optionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length ? value : undefined;
  }

  private date(value: unknown): string {
    const raw = value instanceof Date ? value.toISOString() : this.string(value);
    const date = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw);
    if (Number.isNaN(date.valueOf())) throw new Error(`Invalid portable history timestamp: ${String(value)}`);
    return date.toISOString();
  }
}
