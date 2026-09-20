import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import { PortableHistoryProjectionService } from '@/server/lilka/harness/history/portable-history-projection.service';
import { PortableHistorySanitizer } from '@/server/lilka/harness/history/portable-history-sanitizer.service';
import { PortableJournalService } from '@/server/lilka/harness/history/portable-journal.service';
import { PortableJournalOutbox } from '@/server/lilka/harness/history/portable-journal-outbox.service';
import { PortableJournalReconciliationService } from '@/server/lilka/harness/history/portable-journal-reconciliation.service';
import { PortableSnapshotHistoryProjector } from '@/server/lilka/harness/history/portable-snapshot-history-projector.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('portable append-only history', () => {
  let root: string;
  let local: string;
  let journals: PortableJournalService;
  let projections: PortableHistoryProjectionService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-portable-history-'));
    local = await mkdtemp(join(tmpdir(), 'lilka-portable-cursors-'));
    const sanitizer = new PortableHistorySanitizer();
    journals = new PortableJournalService(sanitizer);
    projections = new PortableHistoryProjectionService(journals, sanitizer);
  });

  afterEach(async () => {
    await Promise.all([rm(root, { recursive: true, force: true }), rm(local, { recursive: true, force: true })]);
  });

  it('appends and imports only the new tail with stable ordering', async () => {
    const conversationId = randomUUID();
    for (let sequence = 1; sequence <= 3; sequence += 1)
      await projections.appendMessage(root, conversationId, message(sequence, { role: 'assistant', text: `message-${sequence}` }));
    const received: number[] = [];
    const cursor = join(local, 'conversation.cursor.json');
    const first = await journals.readIncremental(root, `conversations/${conversationId}/messages.ndjson`, cursor, (record) => received.push(record.sequence));
    expect(first).toMatchObject({ mode: 'rebuild', recordsRead: 3 });
    await projections.appendMessage(root, conversationId, message(4, { role: 'user', text: 'next' }));
    const second = await journals.readIncremental(root, `conversations/${conversationId}/messages.ndjson`, cursor, (record) => received.push(record.sequence));
    expect(second).toMatchObject({ mode: 'tail', recordsRead: 1 });
    expect(received).toEqual([1, 2, 3, 4]);
  });

  it('replays identical records idempotently and drains a crash-safe outbox', async () => {
    const conversationId = randomUUID();
    const record = journals.createRecord({
      kind: 'message',
      aggregateId: conversationId,
      ...message(1, { role: 'user', text: 'once' }),
    });
    const relativePath = `conversations/${conversationId}/messages.ndjson`;
    await journals.append(root, relativePath, record);
    await journals.append(root, relativePath, record);
    expect((await readFile(join(root, relativePath), 'utf8')).trim().split('\n')).toHaveLength(1);
    const second = journals.createRecord({
      kind: 'message',
      aggregateId: conversationId,
      ...message(2, { role: 'assistant', text: 'after crash' }),
    });
    const outbox = new PortableJournalOutbox(journals);
    await outbox.enqueue(join(local, 'outbox'), {
      schemaVersion: 1,
      portableRoot: root,
      relativePath,
      record: second,
    });
    expect(await outbox.flush(join(local, 'outbox'))).toEqual({
      appended: 1,
      failed: 0,
    });
    expect(await outbox.flush(join(local, 'outbox'))).toEqual({
      appended: 0,
      failed: 0,
    });
  });

  it('supports an unlimited journal beyond 500 records and 1 MiB without segmentation', async () => {
    const conversationId = randomUUID();
    const text = 'x'.repeat(2_100);
    for (let sequence = 1; sequence <= 510; sequence += 1)
      await projections.appendMessage(root, conversationId, message(sequence, { role: 'assistant', text }));
    let count = 0;
    const result = await journals.readIncremental(root, `conversations/${conversationId}/messages.ndjson`, join(local, 'large.cursor.json'), () => {
      count += 1;
    });
    expect(count).toBe(510);
    expect(result.cursor.byteOffset).toBeGreaterThan(1024 * 1024);
    expect(result.cursor.lastSequence).toBe(510);
  }, 30_000);

  it('rejects sequence gaps, partial records, prior-line mutation, traversal, and secrets', async () => {
    const conversationId = randomUUID();
    await projections.appendMessage(root, conversationId, message(1, { role: 'user', text: 'safe' }));
    await expect(projections.appendMessage(root, conversationId, message(3, { role: 'user', text: 'gap' }))).rejects.toThrow('sequence must be 2');
    await projections.appendMessage(
      root,
      conversationId,
      message(2, {
        authorization: 'Bearer abcdefghijklmnopqrstuvwxyz',
        text: 'kept',
      }),
    );
    expect(await readFile(join(root, 'conversations', conversationId, 'messages.ndjson'), 'utf8')).not.toContain('Bearer');
    const path = join(root, 'conversations', conversationId, 'messages.ndjson');
    const candidate = join(local, 'candidate.ndjson');
    const source = await readFile(path, 'utf8');
    await writeFile(candidate, source.replace('safe', 'changed'));
    expect(await journals.inspectAppendOnly(path, candidate)).toBe('mutation');
    await appendFile(path, '{"partial":');
    await expect(
      journals.readIncremental(root, `conversations/${conversationId}/messages.ndjson`, join(local, 'partial.cursor'), () => undefined),
    ).rejects.toThrow('partial record');
    await expect(journals.readIncremental(root, '../escape.ndjson', join(local, 'escape.cursor'), () => undefined)).rejects.toThrow('Unsafe');
  });

  it('rejects journal leaf and parent symlinks without touching their external targets', async () => {
    const external = await mkdtemp(join(tmpdir(), 'lilka-portable-external-'));
    try {
      const conversationId = randomUUID();
      await mkdir(join(root, 'conversations'), { recursive: true });
      await symlink(external, join(root, 'conversations', conversationId));
      await expect(projections.appendMessage(root, conversationId, message(1, { text: 'blocked' }))).rejects.toThrow('cannot contain a symlink');
      await expect(
        projections.writeConversation(root, {
          id: conversationId,
          title: 'Must remain confined',
          surface: 'chat',
          archived: false,
          createdAt: '2026-09-17T12:00:00.000Z',
          updatedAt: '2026-09-17T12:00:00.000Z',
        }),
      ).rejects.toThrow('cannot contain a symlink');
      expect(await readdir(external)).toEqual([]);

      await rm(join(root, 'conversations', conversationId), { force: true });
      await mkdir(join(root, 'conversations', conversationId), { recursive: true });
      const externalJournal = join(external, 'messages.ndjson');
      await writeFile(externalJournal, 'external remains unchanged\n');
      await symlink(externalJournal, join(root, 'conversations', conversationId, 'messages.ndjson'));
      await expect(projections.appendMessage(root, conversationId, message(1, { text: 'blocked' }))).rejects.toThrow('cannot contain a symlink');
      expect(await readFile(externalJournal, 'utf8')).toBe('external remains unchanged\n');
    } finally {
      await rm(external, { recursive: true, force: true });
    }
  });

  it('preserves UTF-8 code points split across the 64 KiB read boundary', async () => {
    const conversationId = randomUUID();
    const relativePath = `conversations/${conversationId}/messages.ndjson`;
    let record: ReturnType<PortableJournalService['createRecord']> | undefined;
    for (let length = 64_000; length < 66_000; length += 1) {
      const candidate = journals.createRecord({ kind: 'message', aggregateId: conversationId, ...message(1, { text: `${'a'.repeat(length)}🙂tail` }) });
      if (Buffer.from(`${JSON.stringify(candidate)}\n`).indexOf(Buffer.from('🙂')) === 64 * 1024 - 1) {
        record = candidate;
        break;
      }
    }
    expect(record).toBeDefined();
    await mkdir(join(root, 'conversations', conversationId), { recursive: true });
    await writeFile(join(root, relativePath), `${JSON.stringify(record)}\n`);
    let text = '';
    await journals.readIncremental(root, relativePath, join(local, 'utf8.cursor'), (value) => {
      text = String(value.payload.text);
    });
    expect(text.endsWith('🙂tail')).toBe(true);
    expect(text).not.toContain('�');
  });

  it('retains its cursor after an identical atomic file replacement', async () => {
    const conversationId = randomUUID();
    await projections.appendMessage(root, conversationId, message(1, { role: 'user', text: 'one' }));
    const relativePath = `conversations/${conversationId}/messages.ndjson`;
    const cursor = join(local, 'replace.cursor');
    await journals.readIncremental(root, relativePath, cursor, () => undefined);
    const path = join(root, relativePath);
    const replacement = `${path}.replacement`;
    await writeFile(replacement, await readFile(path));
    await rename(replacement, path);
    const result = await journals.readIncremental(root, relativePath, cursor, () => undefined);
    expect(result.mode).toBe('tail');
    expect(result.recordsRead).toBe(0);
  });

  it('classifies prefix appends, mutations, conflict markers, and tombstoned generations', async () => {
    const conversationId = randomUUID();
    await projections.appendMessage(root, conversationId, message(1, { role: 'user', text: 'base' }));
    const localPath = join(root, 'conversations', conversationId, 'messages.ndjson');
    const incomingPath = join(local, 'incoming.ndjson');
    await writeFile(incomingPath, await readFile(localPath));
    const reconciliation = new PortableJournalReconciliationService(journals);
    expect(
      await reconciliation.reconcile({
        localPath,
        incomingPath,
        aggregateGeneration: 1,
      }),
    ).toEqual({ action: 'identical' });
    await appendFile(
      incomingPath,
      `${JSON.stringify(journals.createRecord({ kind: 'message', aggregateId: conversationId, ...message(2, { text: 'tail' }) }))}\n`,
    );
    expect(
      await reconciliation.reconcile({
        localPath,
        incomingPath,
        aggregateGeneration: 1,
      }),
    ).toMatchObject({ action: 'accept-append', source: 'incoming' });
    await writeFile(incomingPath, '<<<<<<< ours\n=======\n>>>>>>> theirs\n');
    expect(
      await reconciliation.reconcile({
        localPath,
        incomingPath,
        aggregateGeneration: 1,
      }),
    ).toEqual({ action: 'conflict', reason: 'git-markers' });
    expect(
      await reconciliation.reconcile({
        localPath,
        incomingPath: localPath,
        aggregateGeneration: 2,
        tombstone: {
          generation: 2,
          lastDigest: 'sha256:dead',
          deletedAt: '2026-09-17T00:00:00.000Z',
        },
      }),
    ).toEqual({ action: 'keep-deleted', generation: 2 });
    expect(
      reconciliation.nextRestoredGeneration({
        generation: 2,
        lastDigest: 'sha256:dead',
        deletedAt: '2026-09-17T00:00:00.000Z',
      }),
    ).toBe(3);
  });

  it('projects conversation/task documents and inventories bundles without following symlinks', async () => {
    const conversationId = randomUUID();
    await projections.writeConversation(root, {
      id: conversationId,
      title: 'Portable history',
      summary: 'Shared safely',
      surface: 'chat',
      archived: false,
      createdAt: '2026-09-17T12:00:00.000Z',
      updatedAt: '2026-09-17T12:01:00.000Z',
    });
    await projections.writeTerminalTask(root, {
      id: randomUUID(),
      agencyRef: 'agency-release',
      agencyVersionRef: 'version-1',
      request: 'Release safely',
      status: 'completed',
      startedAt: '2026-09-17T12:00:00.000Z',
      finishedAt: '2026-09-17T12:01:00.000Z',
      resultSummary: 'Released',
    });
    const inventory = await new PortableHistoryBundleService().inventory(root);
    expect(inventory).toHaveLength(2);
    expect(inventory.every((entry) => entry.digest.startsWith('sha256:'))).toBe(true);
    await symlink(join(root, 'conversations', conversationId, 'conversation.md'), join(root, 'conversations', conversationId, 'linked.md'));
    await expect(new PortableHistoryBundleService().inventory(root)).rejects.toThrow('cannot include a symlink');
  });

  it('projects the legacy compatibility view into portable histories idempotently', async () => {
    const conversationRef = `conversation:${randomUUID()}`;
    const taskRef = `task:${randomUUID()}`;
    const agencyRef = `agency:${randomUUID()}`;
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      conversations: {
        items: [
          {
            ref: conversationRef,
            title: 'Release',
            kind: 'agency',
            surface: 'chat',
            targetRef: agencyRef,
            updatedAt: '2026-09-17T12:01:00.000Z',
            messages: [
              {
                ref: `message:${randomUUID()}`,
                role: 'user',
                content: 'Ship it',
                createdAt: '2026-09-17T12:00:00.000Z',
              },
            ],
          },
        ],
      },
      tasks: {
        items: [
          {
            ref: taskRef,
            type: 'agency',
            status: 'completed',
            input: 'Ship it',
            output: 'Done',
            agencyRef,
            createdAt: '2026-09-17T12:00:00.000Z',
            updatedAt: '2026-09-17T12:02:00.000Z',
          },
        ],
        comments: [
          {
            ref: `task-comment:${randomUUID()}`,
            taskRef,
            authorType: 'user',
            body: 'Validated',
            evidence: [],
            createdAt: '2026-09-17T12:01:00.000Z',
          },
        ],
        traces: [],
      },
    });
    const projector = new PortableSnapshotHistoryProjector(projections);
    expect(await projector.project(root, snapshot)).toEqual({
      conversations: 1,
      tasks: 1,
      records: 3,
    });
    expect(await projector.project(root, snapshot)).toEqual({
      conversations: 1,
      tasks: 1,
      records: 3,
    });
    const inventory = await new PortableHistoryBundleService().inventory(root);
    expect(inventory.map((entry) => entry.path)).toHaveLength(4);
    expect((await readFile(join(root, 'conversations', conversationRef.split(':')[1]!, 'messages.ndjson'), 'utf8')).trim().split('\n')).toHaveLength(1);
  });

  it('projects history directly from paged database rows without the bounded snapshot', async () => {
    const conversationId = randomUUID();
    const messageId = randomUUID();
    const taskId = randomUUID();
    const agencyId = randomUUID();
    const commentId = randomUUID();
    const query = async (sql: string, parameters: unknown[]) => {
      if (parameters.at(-1) !== 0) return [];
      if (sql.includes('FROM conversation_entity'))
        return [
          {
            id: conversationId,
            title: 'Direct',
            kind: 'agent',
            surface: 'chat',
            archived: 0,
            createdAt: '2026-09-17T12:00:00.000Z',
            updatedAt: '2026-09-17T12:01:00.000Z',
          },
        ];
      if (sql.includes('FROM message_entity'))
        return [
          {
            id: messageId,
            role: 'user',
            content: JSON.stringify('hello'),
            streamParts: JSON.stringify([
              { type: 'reasoning', text: 'hidden chain' },
              { type: 'tool-result', text: 'visible result' },
            ]),
            lifecycleStatus: 'completed',
            createdAt: '2026-09-17T12:00:00.000Z',
          },
        ];
      if (sql.includes('FROM task_entity'))
        return [
          {
            id: taskId,
            agencyId,
            status: 'completed',
            input: 'work',
            output: 'done',
            createdAt: '2026-09-17T12:00:00.000Z',
            updatedAt: '2026-09-17T12:02:00.000Z',
          },
        ];
      if (sql.includes('FROM task_comment_entity'))
        return [
          {
            id: commentId,
            journalKind: 'task-comment',
            authorType: 'user',
            body: 'checked',
            evidence: '[]',
            occurredAt: '2026-09-17T12:01:00.000Z',
          },
        ];
      if (sql.includes('FROM trace_event_entity')) return [];
      throw new Error(`Unexpected query: ${sql}`);
    };
    const direct = new PortableDatabaseHistoryProjector({ query } as never, projections);
    expect(await direct.projectProject(root, 'project-id')).toEqual({
      conversations: 1,
      tasks: 1,
      records: 3,
    });
    expect(await new PortableHistoryBundleService().inventory(root)).toHaveLength(4);
    const messages = await readFile(join(root, 'conversations', conversationId, 'messages.ndjson'), 'utf8');
    expect(messages).not.toContain('hidden chain');
    expect(messages).toContain('visible result');
  });

  it('rejects a newer timestamp when its writer did not observe the current shared metadata', async () => {
    const id = randomUUID();
    const metadata = {
      id,
      title: 'Original',
      kind: 'agent',
      surface: 'chat',
      archived: false,
      createdAt: '2026-09-19T12:00:00.100Z',
      updatedAt: '2026-09-19T12:00:00.100Z',
    };
    const baselineDigest = await projections.writeConversationRevision(root, metadata, { dirty: true, baselineDigest: null });
    await projections.writeConversationRevision(
      root,
      { ...metadata, title: 'A title', updatedAt: '2026-09-19T12:00:00.400Z' },
      { dirty: true, baselineDigest },
    );
    await expect(
      projections.writeConversationRevision(root, { ...metadata, title: 'B title', updatedAt: '2026-09-19T12:00:00.401Z' }, { dirty: true, baselineDigest }),
    ).rejects.toThrow(/metadata conflict/);
    expect(await readFile(join(root, 'conversations', id, 'conversation.md'), 'utf8')).toContain('A title');
  });

  it('imports portable conversations, messages, terminal tasks, and comments idempotently through database upserts', async () => {
    const conversationId = randomUUID();
    const taskId = randomUUID();
    const agencyId = randomUUID();
    await writeFile(join(root, 'lilka.json'), JSON.stringify({ project: { id: 'project-id' } }));
    await projections.writeConversation(root, {
      id: conversationId,
      title: 'Imported',
      kind: 'agent',
      surface: 'chat',
      archived: false,
      createdAt: '2026-09-17T12:00:00.000Z',
      updatedAt: '2026-09-17T12:01:00.000Z',
    });
    await projections.appendMessage(
      root,
      conversationId,
      message(1, {
        role: 'user',
        content: 'hello',
        completionState: 'completed',
      }),
    );
    await projections.writeTerminalTask(root, {
      id: taskId,
      agencyRef: agencyId,
      agencyVersionRef: agencyId,
      request: 'work',
      status: 'completed',
      startedAt: '2026-09-17T12:00:00.000Z',
      finishedAt: '2026-09-17T12:02:00.000Z',
      resultSummary: 'done',
    });
    await projections.appendTaskEvent(root, agencyId, taskId, 'task-comment', {
      ...message(1, { body: 'checked', evidence: [] }),
      author: { kind: 'user' },
    });
    const statements: string[] = [];
    const database = {
      query: async (sql: string) => {
        statements.push(sql);
        return sql.startsWith('SELECT julianday(?)') ? [{ incomingRevision: 0 }] : [];
      },
      transaction: async (operation: (manager: { query: (sql: string) => Promise<unknown[]> }) => Promise<void>) =>
        operation({
          query: async (sql: string) => {
            statements.push(sql);
            return sql.startsWith('SELECT julianday(?)') ? [{ incomingRevision: 0 }] : [];
          },
        }),
    };
    const importer = new PortableDatabaseHistoryImporter(database as never, journals);
    expect(await importer.importProject(root, join(local, 'import-state'), 'project-id')).toEqual({ conversations: 1, tasks: 1, records: 2 });
    expect(statements.some((sql) => sql.includes('INSERT INTO conversation_entity'))).toBe(true);
    expect(statements.some((sql) => sql.includes('INSERT INTO message_entity'))).toBe(true);
    expect(statements.some((sql) => sql.includes('INSERT INTO task_entity'))).toBe(true);
    expect(statements.some((sql) => sql.includes('INSERT INTO task_comment_entity'))).toBe(true);
    const statementCount = statements.length;
    expect(await importer.importProject(root, join(local, 'import-state'), 'project-id')).toEqual({ conversations: 1, tasks: 1, records: 0 });
    const repeated = statements.slice(statementCount);
    expect(repeated.filter((sql) => /INSERT INTO (message_entity|task_comment_entity|trace_event_entity)/.test(sql))).toEqual([]);
    expect(repeated.some((sql) => sql.includes('INSERT INTO conversation_entity'))).toBe(true);
  });

  it('rejects missing project identity, aggregate, kind, and cross-project identity confusion during import', async () => {
    const conversationId = randomUUID();
    await projections.writeConversation(root, {
      id: conversationId,
      title: 'Scoped',
      surface: 'chat',
      archived: false,
      createdAt: '2026-09-17T12:00:00.000Z',
      updatedAt: '2026-09-17T12:01:00.000Z',
    });
    await writeFile(join(root, 'lilka.json'), JSON.stringify({ project: {} }));
    const importer = new PortableDatabaseHistoryImporter({ query: async () => [], transaction: async () => undefined } as never, journals);
    await expect(importer.importProject(root, join(local, 'wrong-project'), 'project-id')).rejects.toThrow('project identity is missing');

    await writeFile(join(root, 'lilka.json'), JSON.stringify({ project: { id: 'project-id' } }));
    const wrongAggregate = journals.createRecord({ kind: 'message', aggregateId: randomUUID(), ...message(1, { role: 'user', content: 'wrong' }) });
    await journals.append(root, `conversations/${conversationId}/messages.ndjson`, wrongAggregate);
    const database = {
      query: async () => [],
      transaction: async (operation: (manager: { query: (sql: string) => Promise<unknown[]> }) => Promise<void>) => operation({ query: async () => [] }),
    };
    await expect(
      new PortableDatabaseHistoryImporter(database as never, journals).importProject(root, join(local, 'wrong-aggregate'), 'project-id'),
    ).rejects.toThrow('aggregate mismatch');

    await rm(join(root, 'conversations', conversationId, 'messages.ndjson'));
    const wrongKind = journals.createRecord({ kind: 'trace', aggregateId: conversationId, ...message(1, { eventType: 'wrong-file' }) });
    await journals.append(root, `conversations/${conversationId}/messages.ndjson`, wrongKind);
    await expect(new PortableDatabaseHistoryImporter(database as never, journals).importProject(root, join(local, 'wrong-kind'), 'project-id')).rejects.toThrow(
      'kind trace is not valid',
    );

    await rm(join(root, 'conversations', conversationId, 'messages.ndjson'));
    const ownedElsewhere = {
      query: async (sql: string) => (sql.includes('FROM conversation_entity') ? [{ ownerId: 'foreign-project' }] : []),
      transaction: async (operation: (manager: { query: (sql: string) => Promise<unknown[]> }) => Promise<void>) =>
        operation({ query: async (sql: string) => (sql.includes('FROM conversation_entity') ? [{ ownerId: 'foreign-project' }] : []) }),
    };
    await expect(
      new PortableDatabaseHistoryImporter(ownedElsewhere as never, journals).importProject(root, join(local, 'foreign-owner'), 'project-id'),
    ).rejects.toThrow('already belongs to another');
  });
});

function message(sequence: number, payload: Record<string, unknown>) {
  return {
    id: randomUUID(),
    aggregateGeneration: 1,
    sequence,
    occurredAt: new Date(1_800_000_000_000 + sequence).toISOString(),
    author: { kind: 'user' as const },
    payload,
  };
}
