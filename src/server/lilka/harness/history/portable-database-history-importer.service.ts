import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PortableDocumentCodec } from '@/server/lilka/harness/portable/portable-document.codec';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { conversationMetadataDigest, PortableConversationMetadataConflict } from './portable-conversation-metadata';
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
    const manifest = JSON.parse(await this.readDocument(portableRoot, 'lilka.json')) as { project?: { id?: unknown } };
    if (typeof manifest.project?.id !== 'string' || !manifest.project.id) throw new Error('Portable history project identity is missing');
    // The portable project identity is shared; projectId belongs to this installation.
    // The resolved project root and entity ownership checks establish local scope.
    const mappings = (await this.dataSource.query('SELECT entityType, localId, harnessRef FROM project_sync_mapping_entity WHERE projectId = ?', [
      projectId,
    ])) as Array<{ entityType: string; localId: string; harnessRef: string }>;
    const localReference = (type: string, ref: string | null): string | null => {
      if (!ref) return null;
      return (
        mappings.find((mapping) => mapping.entityType === type && (mapping.harnessRef === ref || mapping.harnessRef === `${type}:${ref}`))?.localId ??
        ref.replace(new RegExp(`^${type}:`), '')
      );
    };
    let conversations = 0;
    let tasks = 0;
    let records = 0;
    const conversationRoot = join(portableRoot, 'conversations');
    const imported = new Set<string>();
    for (const conversationId of await this.directories(conversationRoot)) {
      const relativeBase = `conversations/${conversationId}`;
      const metadata = this.documents.parse(await this.readDocument(portableRoot, `${relativeBase}/conversation.md`)).frontmatter;
      // Nested children are imported under their parent directory.
      if (this.optionalField(metadata, 'parentConversationRef')) continue;
      const stats = await this.importConversationTree(portableRoot, localStateRoot, projectId, relativeBase, conversationId, null, imported, localReference);
      conversations += stats.conversations;
      records += stats.records;
    }
    const agencyTaskRoot = join(portableRoot, 'agency-tasks');
    for (const agencyId of await this.directories(agencyTaskRoot)) {
      const directory = join(agencyTaskRoot, agencyId);
      const documents = (await readdir(directory, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isFile() && entry.name.endsWith('.md'));
      for (const entry of documents) {
        const taskId = entry.name.slice(0, -3);
        const relativeDocument = `agency-tasks/${agencyId}/${entry.name}`;
        const parsed = this.documents.parse(await this.readDocument(portableRoot, relativeDocument));
        const metadata = parsed.frontmatter;
        if (this.field(metadata, 'id') !== taskId) throw new Error(`Portable task identity mismatch: ${taskId}`);
        if (this.field(metadata, 'agencyRef') !== agencyId) throw new Error(`Portable task agency mismatch: ${taskId}`);
        const request = this.section(parsed.body, 'Request');
        const result = this.section(parsed.body, 'Result');
        const localAgencyId = localReference('agency', agencyId);
        await runSerializedTransaction(this.dataSource, async (manager) => {
          await this.assertOwnedEntity(manager, 'task_entity', taskId, 'projectId', projectId);
          await manager.query(
            'INSERT INTO task_entity (id, type, status, input, output, agencyId, projectId, spawnedByTaskId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, output = excluded.output, updatedAt = excluded.updatedAt WHERE task_entity.projectId = excluded.projectId',
            [
              taskId,
              'agency',
              this.field(metadata, 'status'),
              request,
              result,
              localAgencyId,
              projectId,
              this.optionalField(metadata, 'parentTaskRef'),
              this.databaseDate(this.field(metadata, 'startedAt')),
              this.databaseDate(this.field(metadata, 'finishedAt')),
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
            if (record.kind === 'task-comment') await this.importTaskComment(taskId, record, localReference);
            else if (record.kind === 'trace') await this.importTrace(projectId, null, taskId, record);
          },
        );
        tasks += 1;
      }
    }
    return { conversations, tasks, records };
  }

  private async importConversationTree(
    portableRoot: string,
    localStateRoot: string,
    projectId: string,
    relativeBase: string,
    directoryId: string,
    structuralParentId: string | null,
    imported: Set<string>,
    localReference: (type: string, ref: string | null) => string | null,
  ): Promise<{ conversations: number; records: number }> {
    if (imported.has(directoryId)) return { conversations: 0, records: 0 };
    const metadata = this.documents.parse(await this.readDocument(portableRoot, `${relativeBase}/conversation.md`)).frontmatter;
    if (this.field(metadata, 'id') !== directoryId) throw new Error(`Portable conversation identity mismatch: ${directoryId}`);
    imported.add(directoryId);
    const parentConversationId = this.optionalField(metadata, 'parentConversationRef') ?? structuralParentId;
    const conflict = await runSerializedTransaction(this.dataSource, async (manager) => {
      await this.assertOwnedEntity(manager, 'conversation_entity', directoryId, 'projectId', projectId);
      const revision = this.databaseDate(this.field(metadata, 'updatedAt'));
      const incoming = {
        title: this.field(metadata, 'title'),
        kind: this.optionalField(metadata, 'kind') ?? 'agent',
        surface: this.field(metadata, 'surface'),
        targetId: localReference(this.optionalField(metadata, 'kind') ?? 'agent', this.optionalField(metadata, 'targetRef')),
        parentConversationId,
        archived: metadata.archived ? 1 : 0,
      };
      const digest = conversationMetadataDigest(metadata);
      const rows = await manager.query(
        'SELECT title, kind, surface, targetId, parentConversationId, archived, portableMetadataDirty, portableMetadataBaselineDigest, portableMetadataConflictDigest, julianday(COALESCE(portableMetadataUpdatedAt, updatedAt)) AS revision FROM conversation_entity WHERE id = ?',
        [directoryId],
      );
      const existing = rows[0];
      const sameContent = existing && Object.entries(incoming).every(([key, value]) => (existing[key] ?? null) === value);
      if (
        existing &&
        !existing.portableMetadataDirty &&
        existing.portableMetadataBaselineDigest === digest &&
        !existing.portableMetadataConflictDigest &&
        sameContent
      )
        return null;
      if (existing && !existing.portableMetadataBaselineDigest && !sameContent) {
        await manager.query('UPDATE conversation_entity SET portableMetadataConflictDigest = ? WHERE id = ?', [digest, directoryId]);
        return new PortableConversationMetadataConflict(digest, `${directoryId} has no acknowledged shared baseline; both versions were retained`);
      }
      if (existing?.portableMetadataDirty) {
        // Import runs before projection: retain our pending local edit until it is published.
        if (digest === existing.portableMetadataBaselineDigest) return null;
        if (!sameContent) {
          await manager.query('UPDATE conversation_entity SET portableMetadataConflictDigest = ? WHERE id = ?', [digest, directoryId]);
          return new PortableConversationMetadataConflict(digest, `${directoryId} changed since this installation last observed it`);
        }
      }
      const incomingRevision = existing ? (await manager.query('SELECT julianday(?) AS incomingRevision', [revision]))[0].incomingRevision : undefined;
      if (existing && existing.revision === incomingRevision && !sameContent) {
        await manager.query('UPDATE conversation_entity SET portableMetadataConflictDigest = ? WHERE id = ?', [digest, directoryId]);
        return new PortableConversationMetadataConflict(digest, `${directoryId} has different content at revision ${revision}`);
      }
      if (existing?.portableMetadataDirty && existing.revision > incomingRevision) {
        // Identical public content can rebase without discarding the newer local revision.
        await manager.query('UPDATE conversation_entity SET portableMetadataBaselineDigest = ?, portableMetadataConflictDigest = NULL WHERE id = ?', [
          digest,
          directoryId,
        ]);
        return null;
      }
      await manager.query(
        'INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, archived, projectId, createdAt, updatedAt, portableMetadataUpdatedAt, portableMetadataBaselineDigest, portableMetadataDirty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET title = excluded.title, kind = excluded.kind, surface = excluded.surface, targetId = excluded.targetId, parentConversationId = excluded.parentConversationId, archived = excluded.archived, updatedAt = CASE WHEN julianday(excluded.updatedAt) > julianday(conversation_entity.updatedAt) THEN excluded.updatedAt ELSE conversation_entity.updatedAt END, portableMetadataUpdatedAt = excluded.portableMetadataUpdatedAt, portableMetadataBaselineDigest = excluded.portableMetadataBaselineDigest, portableMetadataDirty = 0, portableMetadataConflictDigest = NULL WHERE conversation_entity.projectId = excluded.projectId AND (conversation_entity.portableMetadataBaselineDigest IS NULL OR julianday(excluded.portableMetadataUpdatedAt) >= julianday(COALESCE(conversation_entity.portableMetadataUpdatedAt, conversation_entity.updatedAt)))',
        [
          directoryId,
          this.field(metadata, 'title'),
          this.optionalField(metadata, 'kind') ?? 'agent',
          this.field(metadata, 'surface'),
          localReference(this.optionalField(metadata, 'kind') ?? 'agent', this.optionalField(metadata, 'targetRef')),
          parentConversationId,
          metadata.archived ? 1 : 0,
          projectId,
          this.databaseDate(this.field(metadata, 'createdAt')),
          this.databaseDate(this.field(metadata, 'updatedAt')),
          this.databaseDate(this.field(metadata, 'updatedAt')),
          digest,
        ],
      );
    });
    if (conflict) throw conflict;
    let records = 0;
    records += await this.importJournal(
      portableRoot,
      `${relativeBase}/messages.ndjson`,
      this.cursor(localStateRoot, `${relativeBase}/messages.ndjson`),
      directoryId,
      new Set(['message']),
      async (record) => this.importMessage(directoryId, record),
    );
    records += await this.importJournal(
      portableRoot,
      `${relativeBase}/traces.ndjson`,
      this.cursor(localStateRoot, `${relativeBase}/traces.ndjson`),
      directoryId,
      new Set(['trace']),
      async (record) => this.importTrace(projectId, directoryId, null, record),
    );
    let conversations = 1;
    const nestedRoot = join(portableRoot, relativeBase, 'subagents');
    for (const childId of await this.directories(nestedRoot)) {
      const stats = await this.importConversationTree(
        portableRoot,
        localStateRoot,
        projectId,
        `${relativeBase}/subagents/${childId}`,
        childId,
        directoryId,
        imported,
        localReference,
      );
      conversations += stats.conversations;
      records += stats.records;
    }
    return { conversations, records };
  }

  private async importMessage(conversationId: string, record: PortableJournalRecord): Promise<void> {
    const payload = record.payload;
    await this.assertOwnedEntity(this.dataSource, 'message_entity', record.id, 'conversationId', conversationId);
    const existing = (await this.dataSource.query('SELECT role, content, streamParts FROM message_entity WHERE id = ?', [record.id])) as Array<{
      role: string;
      content: string;
      streamParts: string | null;
    }>;
    if (existing[0]) {
      const { contentDigest: _digest, schemaVersion: _schema, ...unsigned } = record;
      const comparable = this.journals.createRecord({
        ...unsigned,
        payload: {
          ...record.payload,
          ...('role' in record.payload ? { role: existing[0].role } : {}),
          ...('content' in record.payload ? { content: this.visibleContent(existing[0].content) } : {}),
          ...('streamParts' in record.payload ? { streamParts: this.visibleContent(existing[0].streamParts) } : {}),
        },
      });
      if (comparable.contentDigest !== record.contentDigest) throw new Error(`Portable message ${record.id} conflicts with existing content`);
    }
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
        this.databaseDate(record.occurredAt),
      ],
    );
  }

  private async importTaskComment(
    taskId: string,
    record: PortableJournalRecord,
    localReference: (type: string, ref: string | null) => string | null,
  ): Promise<void> {
    await this.assertOwnedEntity(this.dataSource, 'task_comment_entity', record.id, 'taskId', taskId);
    await this.dataSource.query(
      'INSERT INTO task_comment_entity (id, taskId, stepId, attempt, authorType, authorId, authorName, body, evidence, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      [
        record.id,
        taskId,
        localReference('step', typeof record.payload.stepRef === 'string' ? record.payload.stepRef : null),
        record.payload.attempt ?? null,
        record.author.kind === 'agent' ? 'agent' : record.author.kind === 'system' ? 'system' : 'user',
        record.author.kind === 'agent' ? localReference('agent', record.author.ref ?? null) : (record.author.ref ?? null),
        record.author.name ?? null,
        record.payload.body,
        JSON.stringify(record.payload.evidence ?? []),
        this.databaseDate(record.occurredAt),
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
        this.databaseDate(record.occurredAt),
        this.databaseDate(record.occurredAt),
      ],
    );
    await this.dataSource.query(
      'INSERT INTO trace_event_entity (id, traceId, sequence, type, actorType, actorId, toolCallId, status, payloadVersion, payload, occurredAt, createdAt, spanId, parentSpanId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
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
        this.databaseDate(record.occurredAt),
        this.databaseDate(record.occurredAt),
        record.payload.spanId ?? null,
        record.payload.parentSpanId ?? null,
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

  private async readDocument(root: string, relativePath: string): Promise<string> {
    const path = join(root, relativePath);
    await this.journals.assertNoSymlinkComponents(root, path);
    return readFile(path, 'utf8');
  }

  private visibleContent(raw: string | null): unknown {
    if (raw == null) return null;
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return value;
    return value.filter((part) => part && typeof part === 'object' && !/(?:reasoning|thinking|provider|raw|authorization)/i.test(String(part.type ?? '')));
  }

  private databaseDate(value: string): string {
    return new Date(value).toISOString().replace('T', ' ').replace('Z', '');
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
