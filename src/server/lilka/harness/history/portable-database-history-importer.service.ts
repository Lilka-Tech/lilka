import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PortableDocumentCodec } from '@/server/lilka/harness/portable/portable-document.codec';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { PortableJournalRecord } from './portable-journal.schema';
import { PortableJournalService } from './portable-journal.service';

@Injectable()
export class PortableDatabaseHistoryImporter {
  private readonly documents = new PortableDocumentCodec();

  constructor(
    private readonly dataSource: DataSource,
    private readonly journals: PortableJournalService,
  ) {}

  async importProject(portableRoot: string, localStateRoot: string, projectId: string): Promise<{ conversations: number; tasks: number; records: number }> {
    const manifest = JSON.parse(await readFile(join(portableRoot, 'lilka.json'), 'utf8')) as { project?: { id?: unknown } };
    if (manifest.project?.id !== projectId) throw new Error(`Portable history project mismatch: expected ${projectId}`);
    let conversations = 0;
    let tasks = 0;
    let records = 0;
    for (const conversationId of await this.directories(join(portableRoot, 'conversations'))) {
      const relativeBase = `conversations/${conversationId}`;
      const metadata = this.documents.parse(await readFile(join(portableRoot, relativeBase, 'conversation.md'), 'utf8')).frontmatter;
      if (this.field(metadata, 'id') !== conversationId) throw new Error(`Portable conversation identity mismatch: ${conversationId}`);
      await runSerializedTransaction(this.dataSource, async (manager) => {
        await this.assertOwnedEntity(manager, 'conversation_entity', conversationId, 'projectId', projectId);
        await manager.query(
          'INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, archived, projectId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, archived = excluded.archived, updatedAt = excluded.updatedAt WHERE conversation_entity.projectId = excluded.projectId',
          [
            conversationId,
            this.field(metadata, 'title'),
            this.optionalField(metadata, 'kind') ?? 'agent',
            this.field(metadata, 'surface'),
            this.optionalField(metadata, 'targetRef'),
            this.optionalField(metadata, 'parentConversationRef'),
            metadata.archived ? 1 : 0,
            projectId,
            this.field(metadata, 'createdAt'),
            this.field(metadata, 'updatedAt'),
          ],
        );
      });
      records += await this.importJournal(
        portableRoot,
        `${relativeBase}/messages.ndjson`,
        this.cursor(localStateRoot, `${relativeBase}/messages.ndjson`),
        conversationId,
        new Set(['message']),
        async (record) => this.importMessage(conversationId, record),
      );
      records += await this.importJournal(
        portableRoot,
        `${relativeBase}/traces.ndjson`,
        this.cursor(localStateRoot, `${relativeBase}/traces.ndjson`),
        conversationId,
        new Set(['trace']),
        async (record) => this.importTrace(projectId, conversationId, null, record),
      );
      conversations += 1;
    }
    const agencyTaskRoot = join(portableRoot, 'agency-tasks');
    for (const agencyId of await this.directories(agencyTaskRoot)) {
      const directory = join(agencyTaskRoot, agencyId);
      const documents = (await readdir(directory, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isFile() && entry.name.endsWith('.md'));
      for (const entry of documents) {
        const taskId = entry.name.slice(0, -3);
        const relativeDocument = `agency-tasks/${agencyId}/${entry.name}`;
        const parsed = this.documents.parse(await readFile(join(portableRoot, relativeDocument), 'utf8'));
        const metadata = parsed.frontmatter;
        if (this.field(metadata, 'id') !== taskId) throw new Error(`Portable task identity mismatch: ${taskId}`);
        if (this.field(metadata, 'agencyRef') !== agencyId) throw new Error(`Portable task agency mismatch: ${taskId}`);
        const request = this.section(parsed.body, 'Request');
        const result = this.section(parsed.body, 'Result');
        await runSerializedTransaction(this.dataSource, async (manager) => {
          await this.assertOwnedEntity(manager, 'task_entity', taskId, 'projectId', projectId);
          await manager.query(
            'INSERT INTO task_entity (id, type, status, input, output, agencyId, projectId, agencyVersionId, spawnedByTaskId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, output = excluded.output, updatedAt = excluded.updatedAt WHERE task_entity.projectId = excluded.projectId',
            [
              taskId,
              'agency',
              this.field(metadata, 'status'),
              request,
              result,
              agencyId,
              projectId,
              this.optionalField(metadata, 'agencyVersionRef'),
              this.optionalField(metadata, 'parentTaskRef'),
              this.field(metadata, 'startedAt'),
              this.field(metadata, 'finishedAt'),
            ],
          );
        });
        const relativeJournal = `agency-tasks/${agencyId}/${taskId}.ndjson`;
        records += await this.importJournal(
          portableRoot,
          relativeJournal,
          this.cursor(localStateRoot, relativeJournal),
          taskId,
          new Set(['task-comment', 'task-event', 'trace']),
          async (record) => {
            if (record.kind === 'task-comment') await this.importTaskComment(taskId, record);
            else if (record.kind === 'trace') await this.importTrace(projectId, null, taskId, record);
          },
        );
        tasks += 1;
      }
    }
    return { conversations, tasks, records };
  }

  private async importMessage(conversationId: string, record: PortableJournalRecord): Promise<void> {
    const payload = record.payload;
    await this.assertOwnedEntity(this.dataSource, 'message_entity', record.id, 'conversationId', conversationId);
    await this.dataSource.query(
      'INSERT INTO message_entity (id, actorUserId, authorName, role, content, streamParts, input, output, conversationId, revisionOfMessageId, lifecycleStatus, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      [
        record.id,
        record.author.ref ?? null,
        record.author.name ?? null,
        typeof payload.role === 'string' ? payload.role : record.author.kind,
        JSON.stringify(payload.content ?? ''),
        payload.streamParts == null ? null : JSON.stringify(payload.streamParts),
        typeof payload.input === 'string' ? payload.input : null,
        typeof payload.output === 'string' ? payload.output : null,
        conversationId,
        record.supersedes ?? null,
        typeof payload.completionState === 'string' ? payload.completionState : 'completed',
        record.occurredAt,
      ],
    );
  }

  private async importTaskComment(taskId: string, record: PortableJournalRecord): Promise<void> {
    await this.assertOwnedEntity(this.dataSource, 'task_comment_entity', record.id, 'taskId', taskId);
    await this.dataSource.query(
      'INSERT INTO task_comment_entity (id, taskId, stepId, attempt, authorType, authorId, authorName, body, evidence, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      [
        record.id,
        taskId,
        record.payload.stepRef ?? null,
        record.payload.attempt ?? null,
        record.author.kind === 'agent' ? 'agent' : record.author.kind === 'system' ? 'system' : 'user',
        record.author.ref ?? null,
        record.author.name ?? null,
        record.payload.body,
        JSON.stringify(record.payload.evidence ?? []),
        record.occurredAt,
      ],
    );
  }

  private async importTrace(projectId: string, conversationId: string | null, taskId: string | null, record: PortableJournalRecord): Promise<void> {
    const traceId = typeof record.payload.traceRef === 'string' ? this.uuid(record.payload.traceRef) : this.uuid(`${record.aggregateId}:portable-trace`);
    await this.assertOwnedEntity(this.dataSource, 'execution_trace_entity', traceId, 'projectId', projectId);
    await this.dataSource.query(
      'INSERT INTO execution_trace_entity (id, projectId, conversationId, taskId, kind, lastEventSequence, status, schemaVersion, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      [
        traceId,
        projectId,
        conversationId,
        taskId,
        conversationId ? 'conversation' : 'task',
        record.sequence,
        'completed',
        1,
        record.occurredAt,
        record.occurredAt,
      ],
    );
    await this.dataSource.query(
      'INSERT INTO trace_event_entity (id, traceId, sequence, type, actorType, actorId, toolCallId, status, payloadVersion, payload, occurredAt, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      [
        record.id,
        traceId,
        record.sequence,
        typeof record.payload.eventType === 'string' ? record.payload.eventType : 'portable-event',
        record.author.kind,
        record.author.ref ?? null,
        record.payload.toolCallId ?? null,
        record.payload.status ?? null,
        1,
        JSON.stringify(record.payload.summary ?? {}),
        record.occurredAt,
        record.occurredAt,
      ],
    );
  }

  private async importJournal(
    root: string,
    relativePath: string,
    cursor: string,
    aggregateId: string,
    kinds: ReadonlySet<PortableJournalRecord['kind']>,
    consume: (record: PortableJournalRecord) => Promise<void>,
  ): Promise<number> {
    try {
      return (
        await this.journals.readIncremental(root, relativePath, cursor, async (record) => {
          if (record.aggregateId !== aggregateId) throw new Error(`Portable journal aggregate mismatch in ${relativePath}`);
          if (!kinds.has(record.kind)) throw new Error(`Portable journal kind ${record.kind} is not valid for ${relativePath}`);
          await consume(record);
        })
      ).recordsRead;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw error;
    }
  }

  private async assertOwnedEntity(
    queryable: { query: (sql: string, parameters?: unknown[]) => Promise<unknown> },
    table: string,
    id: string,
    ownerColumn: string,
    ownerId: string,
  ): Promise<void> {
    const rows = (await queryable.query(`SELECT ${ownerColumn} AS ownerId FROM ${table} WHERE id = ? LIMIT 1`, [id])) as Array<{ ownerId?: unknown }>;
    if (rows.length && rows[0]?.ownerId !== ownerId) throw new Error(`Portable history id ${id} already belongs to another project aggregate`);
  }

  private async directories(root: string): Promise<string[]> {
    return (await readdir(root, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory() && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  }

  private cursor(localRoot: string, relativePath: string): string {
    return join(localRoot, 'journal-cursors', `${createHash('sha256').update(relativePath).digest('hex')}.json`);
  }

  private field(metadata: Record<string, string | number | boolean | null>, key: string): string {
    const value = metadata[key];
    if (typeof value !== 'string' || !value.length) throw new Error(`Portable history metadata is missing ${key}`);
    return value;
  }

  private optionalField(metadata: Record<string, string | number | boolean | null>, key: string): string | null {
    const value = metadata[key];
    return typeof value === 'string' && value.length ? value : null;
  }

  private section(body: string, heading: string): string {
    const match = new RegExp(`(?:^|\\n)# ${heading}\\n\\n([\\s\\S]*?)(?=\\n# |$)`).exec(body);
    return match?.[1]?.trim() ?? '';
  }

  private uuid(source: string): string {
    const raw = source.includes(':') ? source.slice(source.indexOf(':') + 1) : source;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)) return raw;
    const hash = createHash('sha256').update(source).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }
}
