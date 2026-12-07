import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { PortableConversationMetadataConflict } from './portable-conversation-metadata';
import { PortableHistoryProjectionService } from './portable-history-projection.service';

const PAGE_SIZE = 250;
const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled'] as const;

type Row = Record<string, unknown>;

/** Projects unbounded history directly from the transactional store in pages. */
@Injectable()
export class PortableDatabaseHistoryProjector {
  constructor(
    private readonly dataSource: DataSource,
    private readonly projection: PortableHistoryProjectionService,
  ) {}

  async projectProject(portableRoot: string, projectId: string): Promise<{ conversations: number; tasks: number; records: number }> {
    const mappings = (await this.dataSource.query('SELECT entityType, localId, harnessRef FROM project_sync_mapping_entity WHERE projectId = ?', [
      projectId,
    ])) as Array<{ entityType: string; localId: string; harnessRef: string }>;
    const reference = (type: string, id: unknown): string | undefined =>
      typeof id === 'string' && id
        ? (mappings.find((mapping) => mapping.entityType === type && mapping.localId === id)?.harnessRef ?? `${type}:${id}`)
        : undefined;
    let conversations = 0;
    let tasks = 0;
    let records = 0;
    const conversationRows: Row[] = [];
    for await (const conversation of this.pages(
      'SELECT id, title, kind, surface, targetId, parentConversationId, archived, createdAt, COALESCE(portableMetadataUpdatedAt, updatedAt) AS updatedAt, portableMetadataBaselineDigest, portableMetadataDirty FROM conversation_entity WHERE projectId = ? ORDER BY id',
      [projectId],
    ))
      conversationRows.push(conversation);
    const conversationIds = new Set(conversationRows.map((conversation) => this.string(conversation.id)));
    const childrenByParent = new Map<string, Row[]>();
    const roots: Row[] = [];
    for (const conversation of conversationRows) {
      const parentId = this.optionalString(conversation.parentConversationId);
      if (parentId && conversationIds.has(parentId)) {
        const children = childrenByParent.get(parentId) ?? [];
        children.push(conversation);
        childrenByParent.set(parentId, children);
      } else roots.push(conversation);
    }
    const visited = new Set<string>();
    for (const root of roots) {
      const stats = await this.projectConversationTree(
        portableRoot,
        projectId,
        root,
        `conversations/${this.string(root.id)}`,
        childrenByParent,
        reference,
        visited,
      );
      conversations += stats.conversations;
      records += stats.records;
    }
    // A parent cycle must never hide history from the portable export.
    for (const conversation of conversationRows) {
      if (visited.has(this.string(conversation.id))) continue;
      const stats = await this.projectConversationTree(
        portableRoot,
        projectId,
        conversation,
        `conversations/${this.string(conversation.id)}`,
        childrenByParent,
        reference,
        visited,
      );
      conversations += stats.conversations;
      records += stats.records;
    }
    for await (const task of this.pages(
      `SELECT id, agencyId, input, output, status, createdAt, updatedAt, spawnedByTaskId FROM task_entity WHERE projectId = ? AND agencyId IS NOT NULL AND status IN (${TERMINAL_STATUSES.map(() => '?').join(',')}) ORDER BY id`,
      [projectId, ...TERMINAL_STATUSES],
    )) {
      const id = this.string(task.id);
      const agencyId = this.string(reference('agency', task.agencyId)).replace(/^agency:/, '');
      await this.projection.writeTerminalTask(portableRoot, {
        id,
        agencyRef: agencyId,
        agencyVersionRef: agencyId,
        request: this.optionalString(task.input) ?? '',
        status: this.string(task.status) as 'completed' | 'failed' | 'cancelled',
        startedAt: this.date(task.createdAt),
        finishedAt: this.date(task.updatedAt),
        resultSummary: this.optionalString(task.output),
        parentTaskRef: this.optionalString(task.spawnedByTaskId),
      });
      await this.projection.withJournalIndex(portableRoot, `agency-tasks/${agencyId}/${id}.ndjson`, async (options) => {
        let taskSequence = 1;
        await this.projection.appendTaskEvent(
          portableRoot,
          agencyId,
          id,
          'task-event',
          {
            id: this.stableUuid(`${id}:terminal`),
            aggregateGeneration: 1,
            sequence: taskSequence,
            occurredAt: this.date(task.updatedAt),
            author: { kind: 'system' },
            payload: { status: task.status },
          },
          options,
        );
        records += 1;
        for await (const event of this.taskEvents(projectId, id, reference)) {
          taskSequence += 1;
          await this.projection.appendTaskEvent(
            portableRoot,
            agencyId,
            id,
            event.kind,
            {
              id: event.id,
              aggregateGeneration: 1,
              sequence: taskSequence,
              occurredAt: event.occurredAt,
              author: event.author,
              payload: event.payload,
            },
            options,
          );
          records += 1;
        }
      });
      tasks += 1;
    }
    return { conversations, tasks, records };
  }

  private async projectConversationTree(
    portableRoot: string,
    projectId: string,
    conversation: Row,
    relativeDirectory: string,
    childrenByParent: Map<string, Row[]>,
    reference: (type: string, id: unknown) => string | undefined,
    visited: Set<string>,
  ): Promise<{ conversations: number; records: number }> {
    const id = this.string(conversation.id);
    if (visited.has(id)) return { conversations: 0, records: 0 };
    visited.add(id);
    const digest = await this.projection
      .writeConversationRevision(
        portableRoot,
        {
          id,
          title: this.string(conversation.title),
          kind: this.string(conversation.kind),
          surface: this.string(conversation.surface),
          targetRef: reference(this.string(conversation.kind), conversation.targetId),
          parentConversationRef: this.optionalString(conversation.parentConversationId),
          archived: Boolean(conversation.archived),
          createdAt: this.date(conversation.createdAt),
          updatedAt: this.date(conversation.updatedAt),
        },
        { baselineDigest: this.optionalString(conversation.portableMetadataBaselineDigest) ?? null, dirty: Boolean(conversation.portableMetadataDirty) },
        relativeDirectory,
      )
      .catch(async (error: unknown) => {
        if (error instanceof PortableConversationMetadataConflict) {
          await serializeDataSourceWrite(this.dataSource, () =>
            this.dataSource.query('UPDATE conversation_entity SET portableMetadataConflictDigest = ? WHERE id = ? AND projectId = ?', [
              error.sharedDigest,
              id,
              projectId,
            ]),
          );
        }
        throw error;
      });
    if (digest && (digest !== conversation.portableMetadataBaselineDigest || conversation.portableMetadataDirty)) {
      await serializeDataSourceWrite(this.dataSource, () =>
        this.dataSource.query(
          'UPDATE conversation_entity SET portableMetadataBaselineDigest = ?, portableMetadataConflictDigest = NULL, portableMetadataDirty = CASE WHEN julianday(COALESCE(portableMetadataUpdatedAt, updatedAt)) = julianday(?) THEN 0 ELSE portableMetadataDirty END WHERE id = ? AND projectId = ?',
          [digest, this.date(conversation.updatedAt), id, projectId],
        ),
      );
    }
    let records = 0;
    await this.projection.withJournalIndex(portableRoot, `${relativeDirectory}/messages.ndjson`, async (options) => {
      let sequence = 0;
      for await (const message of this.pages(
        `SELECT id, actorUserId, authorName, role, content, streamParts, input, output, revisionOfMessageId, lifecycleStatus, createdAt FROM message_entity WHERE conversationId = ? AND (lifecycleStatus IS NULL OR lifecycleStatus IN ('completed', 'failed', 'cancelled')) ORDER BY createdAt, id`,
        [id],
      )) {
        sequence += 1;
        await this.projection.appendMessage(
          portableRoot,
          id,
          {
            id: this.string(message.id),
            aggregateGeneration: 1,
            sequence,
            occurredAt: this.date(message.createdAt),
            author: {
              kind: this.authorKind(message.role),
              ref: this.optionalString(message.actorUserId),
              name: this.optionalString(message.authorName),
            },
            supersedes: this.optionalString(message.revisionOfMessageId),
            payload: {
              role: this.string(message.role),
              content: this.visibleParts(this.json(message.content)),
              streamParts: this.visibleParts(this.json(message.streamParts)),
              input: this.optionalString(message.input),
              output: this.optionalString(message.output),
              completionState: this.optionalString(message.lifecycleStatus) ?? 'completed',
            },
          },
          options,
          relativeDirectory,
        );
        records += 1;
      }
    });
    records += await this.projectConversationTraces(portableRoot, projectId, id, relativeDirectory);
    let conversations = 1;
    for (const child of childrenByParent.get(id) ?? []) {
      const childId = this.string(child.id);
      const stats = await this.projectConversationTree(
        portableRoot,
        projectId,
        child,
        `${relativeDirectory}/subagents/${childId}`,
        childrenByParent,
        reference,
        visited,
      );
      conversations += stats.conversations;
      records += stats.records;
      await this.projection.removeConversationDirectory(portableRoot, childId);
    }
    return { conversations, records };
  }

  private async projectConversationTraces(root: string, projectId: string, conversationId: string, relativeDirectory: string): Promise<number> {
    let count = 0;
    await this.projection.withJournalIndex(root, `${relativeDirectory}/traces.ndjson`, async (options) => {
      for await (const event of this.traceEvents('conversationId', projectId, conversationId)) {
        count += 1;
        await this.projection.appendConversationTrace(
          root,
          conversationId,
          {
            id: event.id,
            aggregateGeneration: 1,
            sequence: count,
            occurredAt: event.occurredAt,
            author: event.author,
            payload: event.payload,
          },
          options,
          relativeDirectory,
        );
      }
    });
    return count;
  }

  private async *taskEvents(projectId: string, taskId: string, reference: (type: string, id: unknown) => string | undefined) {
    const sql = `SELECT c.id, 'task-comment' AS journalKind, c.createdAt AS occurredAt, c.authorType, c.authorId, c.authorName, c.body, c.stepId, c.attempt, c.evidence, NULL AS traceId, NULL AS eventType, NULL AS status, NULL AS toolCallId, NULL AS payload
      FROM task_comment_entity c WHERE c.taskId = ?
      UNION ALL
      SELECT e.id, 'trace' AS journalKind, e.occurredAt, 'system' AS authorType, e.actorId AS authorId, NULL AS authorName, NULL AS body, e.stepId, NULL AS attempt, NULL AS evidence, t.id AS traceId, e.type AS eventType, e.status, e.toolCallId, e.payload
      FROM trace_event_entity e INNER JOIN execution_trace_entity t ON t.id = e.traceId WHERE t.projectId = ? AND t.taskId = ?
      ORDER BY occurredAt, id`;
    for await (const event of this.pages(sql, [taskId, projectId, taskId])) {
      const kind = event.journalKind === 'trace' ? ('trace' as const) : ('task-comment' as const);
      yield {
        id: this.string(event.id),
        kind,
        occurredAt: this.date(event.occurredAt),
        author: {
          kind: event.authorType === 'agent' ? ('agent' as const) : event.authorType === 'system' ? ('system' as const) : ('user' as const),
          ref: event.authorType === 'agent' ? reference('agent', event.authorId) : this.optionalString(event.authorId),
          name: this.optionalString(event.authorName),
        },
        payload:
          kind === 'trace'
            ? {
                traceRef: event.traceId,
                eventType: event.eventType,
                status: event.status,
                toolCallId: event.toolCallId,
                summary: this.json(event.payload),
              }
            : {
                body: this.string(event.body),
                stepRef: reference('step', event.stepId) ?? null,
                attempt: event.attempt,
                evidence: this.json(event.evidence),
              },
      };
    }
  }

  private async *traceEvents(ownerColumn: 'conversationId' | 'taskId', projectId: string, ownerId: string) {
    for await (const event of this.pages(
      `SELECT e.id, e.type, e.status, e.toolCallId, e.spanId, e.parentSpanId, e.actorType, e.actorId, e.occurredAt, e.payload, t.id AS traceId FROM trace_event_entity e INNER JOIN execution_trace_entity t ON t.id = e.traceId WHERE t.projectId = ? AND t.${ownerColumn} = ? ORDER BY e.occurredAt, e.sequence, e.id`,
      [projectId, ownerId],
    ))
      yield {
        id: this.string(event.id),
        kind: 'trace' as const,
        occurredAt: this.date(event.occurredAt),
        author: {
          kind: 'system' as const,
          ref: this.optionalString(event.actorId),
        },
        payload: {
          traceRef: event.traceId,
          eventType: event.type,
          status: event.status,
          toolCallId: event.toolCallId,
          spanId: event.spanId,
          parentSpanId: event.parentSpanId,
          summary: this.json(event.payload),
        },
      };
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

  private visibleParts(value: unknown): unknown {
    if (!Array.isArray(value)) return value;
    return value.filter((part) => {
      if (!part || typeof part !== 'object') return false;
      const type = String((part as Record<string, unknown>).type ?? '');
      return !/(?:reasoning|thinking|provider|raw|authorization)/i.test(type);
    });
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

  private authorKind(role: unknown): 'user' | 'assistant' | 'system' | 'tool' {
    return role === 'assistant' ? 'assistant' : role === 'system' ? 'system' : role === 'tool' ? 'tool' : 'user';
  }

  private stableUuid(source: string): string {
    // Task lifecycle ids are internal deterministic UUIDs; entity-backed rows retain their ids.
    const hash = createHash('sha256').update(source).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }
}
