import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableHistoryProjectionService } from '@/server/lilka/harness/history/portable-history-projection.service';
import { PortableHistorySanitizer } from '@/server/lilka/harness/history/portable-history-sanitizer.service';
import { PortableJournalService } from '@/server/lilka/harness/history/portable-journal.service';
import { withPortableRootLock } from '@/server/lilka/harness/portable/portable-root-lock';

// Two actual SQLite databases, and the real importer/projector/journal services.
// HTTP lifecycle, inference and container restarts are covered by the Docker suite.
describe('portable history between independent SQLite installations', () => {
  let directory: string;
  let root: string;
  let a: DataSource;
  let b: DataSource;
  let journals: PortableJournalService;
  let projection: PortableHistoryProjectionService;
  const projectA = randomUUID();
  const projectB = randomUUID();
  const conversation = randomUUID();
  const portableAgent = randomUUID();
  const agentA = randomUUID();
  const agentB = randomUUID();

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-sharing-history-'));
    root = join(directory, 'shared');
    await mkdir(root);
    await writeFile(join(root, 'lilka.json'), JSON.stringify({ project: { id: 'shared-identity' } }));
    [a, b] = await Promise.all(
      ['a', 'b'].map(async (id) => {
        const db = await new DataSource({ type: 'sqlite', database: join(directory, `${id}.db`) }).initialize();
        for (const sql of [
          'CREATE TABLE project_sync_mapping_entity (entityType TEXT, localId TEXT, harnessRef TEXT, projectId TEXT)',
          'CREATE TABLE conversation_entity (id TEXT PRIMARY KEY, title TEXT, kind TEXT, surface TEXT, targetId TEXT, parentConversationId TEXT, archived INTEGER, projectId TEXT, createdAt TEXT, updatedAt TEXT, portableMetadataUpdatedAt TEXT, portableMetadataBaselineDigest TEXT, portableMetadataDirty INTEGER DEFAULT 0, portableMetadataConflictDigest TEXT)',
          'CREATE TABLE message_entity (id TEXT PRIMARY KEY, actorUserId TEXT, authorName TEXT, role TEXT, content TEXT, streamParts TEXT, input TEXT, output TEXT, conversationId TEXT, revisionOfMessageId TEXT, lifecycleStatus TEXT, createdAt TEXT)',
          'CREATE TABLE task_entity (id TEXT PRIMARY KEY, type TEXT, agencyId TEXT, input TEXT, output TEXT, status TEXT, createdAt TEXT, updatedAt TEXT, spawnedByTaskId TEXT, projectId TEXT)',
          'CREATE TABLE task_comment_entity (id TEXT PRIMARY KEY, taskId TEXT, stepId TEXT, attempt INTEGER, authorType TEXT, authorId TEXT, authorName TEXT, body TEXT, evidence TEXT, createdAt TEXT)',
          'CREATE TABLE execution_trace_entity (id TEXT PRIMARY KEY, projectId TEXT, conversationId TEXT, taskId TEXT)',
          'CREATE TABLE trace_event_entity (id TEXT PRIMARY KEY, traceId TEXT, stepId TEXT, type TEXT, status TEXT, toolCallId TEXT, spanId TEXT, parentSpanId TEXT, actorType TEXT, actorId TEXT, occurredAt TEXT, payload TEXT, sequence INTEGER)',
        ])
          await db.query(sql);
        return db;
      }),
    );
    for (const [db, project, agent] of [
      [a, projectA, agentA],
      [b, projectB, agentB],
    ] as const)
      await db.query('INSERT INTO project_sync_mapping_entity VALUES (?, ?, ?, ?)', ['agent', agent, `agent:${portableAgent}`, project]);
    await a.query(
      'INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, archived, projectId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [conversation, 'Shared conversation', 'agent', 'chat', agentA, null, 0, projectA, '2026-09-19 12:00:00.000', '2026-09-19 12:00:00.000'],
    );
    const sanitizer = new PortableHistorySanitizer();
    journals = new PortableJournalService(sanitizer);
    projection = new PortableHistoryProjectionService(journals, sanitizer);
  });

  afterEach(async () => {
    await Promise.all([a?.destroy(), b?.destroy()]);
    await rm(directory, { recursive: true, force: true });
  });

  async function add(db: DataSource, text: string, time: string, lifecycle = 'completed') {
    return addTo(db, conversation, text, time, lifecycle);
  }
  async function addTo(db: DataSource, conversationId: string, text: string, time: string, lifecycle = 'completed') {
    const id = randomUUID();
    await db.query('INSERT INTO message_entity (id, role, content, conversationId, lifecycleStatus, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      'user',
      JSON.stringify(text),
      conversationId,
      lifecycle,
      time,
    ]);
    return id;
  }
  const project = (db: DataSource, id: string) => new PortableDatabaseHistoryProjector(db, projection).projectProject(root, id);
  const load = (db: DataSource, id: string) => new PortableDatabaseHistoryImporter(db, journals).importProject(root, join(directory, id), id);

  it('resolves portable agent refs, preserves message identity/timestamps, and merges concurrent writers without duplication', async () => {
    const first = await add(a, 'A starts', '2026-09-19 12:01:00.000');
    await project(a, projectA);
    await load(b, projectB);
    expect((await b.query('SELECT targetId, projectId FROM conversation_entity'))[0]).toEqual({ targetId: agentB, projectId: projectB });
    expect((await b.query('SELECT id, createdAt FROM message_entity'))[0]).toEqual({ id: first, createdAt: '2026-09-19 12:01:00.000' });
    const second = await add(b, 'B continues', '2026-09-19 12:02:00.000');
    const third = await add(a, 'A concurrently continues', '2026-09-19 12:01:30.000');
    await Promise.all([project(a, projectA), project(b, projectB)]);
    await Promise.all([load(a, projectA), load(b, projectB)]);
    await Promise.all([project(a, projectA), project(b, projectB)]);
    await Promise.all([load(a, projectA), load(b, projectB)]);
    const rowsA = await a.query('SELECT id, content, createdAt FROM message_entity ORDER BY createdAt, id');
    const rowsB = await b.query('SELECT id, content, createdAt FROM message_entity ORDER BY createdAt, id');
    expect(rowsA).toEqual(rowsB);
    expect(rowsA.map((row: { id: string }) => row.id)).toEqual([first, third, second]);
    const records = (await readFile(join(root, 'conversations', conversation, 'messages.ndjson'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(records.map((record) => record.sequence)).toEqual([1, 2, 3]);
    expect(new Set(records.map((record) => record.id)).size).toBe(3);
  });

  it('indexes history once per projection pass and hashes only a newly appended tail', async () => {
    for (let index = 0; index < 64; index++) await add(a, `message ${index}`, new Date(1_800_000_000_000 + index).toISOString());
    await project(a, projectA);
    const inspect = journals as unknown as {
      readIncrementalUnlocked: (...args: unknown[]) => Promise<unknown>;
      digestPrefix: (...args: unknown[]) => Promise<string>;
    };
    const reads = spyOn(inspect, 'readIncrementalUnlocked');
    const digests = spyOn(inspect, 'digestPrefix');
    try {
      await project(a, projectA);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(digests).toHaveBeenCalledTimes(0);
      reads.mockClear();
      digests.mockClear();
      await add(a, 'one new message', '2027-01-01 12:00:00.000');
      await project(a, projectA);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(digests).toHaveBeenCalledTimes(1);
    } finally {
      reads.mockRestore();
      digests.mockRestore();
    }
  });

  it('resolves terminal task agencies, versions, steps and agent authors in the other installation', async () => {
    const task = randomUUID();
    const agency = randomUUID();
    const agencyA = randomUUID();
    const agencyB = randomUUID();
    const step = randomUUID();
    const stepA = randomUUID();
    const stepB = randomUUID();
    for (const [db, projectId, localAgency, localStep] of [
      [a, projectA, agencyA, stepA],
      [b, projectB, agencyB, stepB],
    ] as const) {
      await db.query('INSERT INTO project_sync_mapping_entity VALUES (?, ?, ?, ?)', ['agency', localAgency, `agency:${agency}`, projectId]);
      await db.query('INSERT INTO project_sync_mapping_entity VALUES (?, ?, ?, ?)', ['step', localStep, `step:${step}`, projectId]);
    }
    await a.query('INSERT INTO task_entity (id, type, agencyId, input, output, status, createdAt, updatedAt, projectId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      task,
      'agency',
      agencyA,
      'Release',
      'Done',
      'completed',
      '2026-09-19 12:00:00.000',
      '2026-09-19 12:01:00.000',
      projectA,
    ]);
    await a.query('INSERT INTO task_comment_entity VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      randomUUID(),
      task,
      stepA,
      1,
      'agent',
      agentA,
      'Shared Agent',
      'Verified',
      '[]',
      '2026-09-19 12:00:30.000',
    ]);
    await project(a, projectA);
    await load(b, projectB);
    expect((await b.query('SELECT agencyId, status, output FROM task_entity'))[0]).toEqual({
      agencyId: agencyB,
      status: 'completed',
      output: 'Done',
    });
    expect((await b.query('SELECT stepId, authorId FROM task_comment_entity'))[0]).toEqual({ stepId: stepB, authorId: agentB });
    await project(b, projectB);
    await load(a, projectA);
    expect((await a.query('SELECT count(*) AS total FROM task_comment_entity'))[0].total).toBe(1);
  });

  it('publishes a message only when final, then rejects conflicting content for that identity', async () => {
    const id = await add(a, 'in progress', '2026-09-19 12:01:00.000', 'generating');
    await project(a, projectA);
    expect((await load(b, projectB)).records).toBe(0);
    await a.query('UPDATE message_entity SET content = ?, lifecycleStatus = ? WHERE id = ?', [JSON.stringify('finished'), 'completed', id]);
    await project(a, projectA);
    await load(b, projectB);
    expect((await b.query('SELECT content FROM message_entity'))[0].content).toBe(JSON.stringify('finished'));
    await b.query('UPDATE message_entity SET content = ? WHERE id = ?', [JSON.stringify('unexpected mutation'), id]);
    await expect(project(b, projectB)).rejects.toThrow('different content');
    await expect(new PortableDatabaseHistoryImporter(b, journals).importProject(root, join(directory, 'rebuild-conflict'), projectB)).rejects.toThrow(
      'conflicts with existing content',
    );
    expect(await readFile(join(root, 'conversations', conversation, 'messages.ndjson'), 'utf8')).not.toContain('unexpected mutation');
  });

  it('recovers a journal kernel lock after SIGKILL of its owning process', async () => {
    const lockModule = resolve('src/server/lilka/harness/portable/portable-root-lock.ts');
    const child = Bun.spawn(
      [
        process.execPath,
        '-e',
        `import { withPortableRootLock } from ${JSON.stringify(lockModule)}; await withPortableRootLock(${JSON.stringify(root)}, async () => { console.log('LOCKED'); await new Promise(() => {}); }, '.crash-journal.lock');`,
      ],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    try {
      const reader = child.stdout.getReader();
      const ready = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Child did not acquire kernel lock')), 5_000)),
      ]);
      expect(new TextDecoder().decode(ready.value)).toContain('LOCKED');
      reader.releaseLock();
      child.kill('SIGKILL');
      await child.exited;
      const started = performance.now();
      expect(await withPortableRootLock(root, async () => 'recovered', '.crash-journal.lock')).toBe('recovered');
      expect(performance.now() - started).toBeLessThan(1_000);
    } finally {
      child.kill();
      await child.exited;
    }
  });

  it('rolls back only an interrupted append after process death and replays its unacknowledged record', async () => {
    const relative = `conversations/${conversation}/messages.ndjson`;
    const first = journals.createRecord({
      id: randomUUID(),
      kind: 'message',
      aggregateId: conversation,
      aggregateGeneration: 1,
      sequence: 1,
      occurredAt: new Date().toISOString(),
      author: { kind: 'user' },
      payload: { content: 'committed' },
    });
    await journals.append(root, relative, first);
    const path = join(root, relative);
    const committed = await readFile(path, 'utf8');
    // Fault injection occurs at the OS write boundary: the real writer's marker
    // is persisted, then the child dies with only a partial syscall payload.
    const child = Bun.spawn(
      [
        process.execPath,
        '-e',
        `
      import { open } from 'node:fs/promises';
      import { dirname, basename } from 'node:path';
      import { withPortableRootLock } from ${JSON.stringify(resolve('src/server/lilka/harness/portable/portable-root-lock.ts'))};
      import { PortableJournalService } from ${JSON.stringify(resolve('src/server/lilka/harness/history/portable-journal.service.ts'))};
      import { PortableHistorySanitizer } from ${JSON.stringify(resolve('src/server/lilka/harness/history/portable-history-sanitizer.service.ts'))};
      const path = ${JSON.stringify(path)};
      await withPortableRootLock(dirname(path), async () => {
        const journal = new PortableJournalService(new PortableHistorySanitizer());
        const handle = await open(path, 'a'); const details = await handle.stat();
        await journal.writeAppendMarker(path, { byteOffset: details.size, fileIdentity: details.dev + ':' + details.ino });
        await handle.writeFile('{"partial":'); await handle.sync();
        console.log('PARTIAL'); await new Promise(() => {});
      }, '.' + basename(path) + '.lock');
    `,
      ],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    try {
      const reader = child.stdout.getReader();
      const ready = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Child did not reach interrupted append')), 5_000)),
      ]);
      expect(new TextDecoder().decode(ready.value)).toContain('PARTIAL');
      reader.releaseLock();
      child.kill('SIGKILL');
      await child.exited;
      const recovered: string[] = [];
      await journals.readIncremental(root, relative, join(directory, 'recovery.cursor'), (record) => {
        recovered.push(record.id);
      });
      expect(recovered).toEqual([first.id]);
      expect(await readFile(path, 'utf8')).toBe(committed);
      const { schemaVersion: _schema, contentDigest: _digest, ...unsigned } = first;
      await journals.append(
        root,
        relative,
        journals.createRecord({ ...unsigned, id: randomUUID(), sequence: 2, payload: { content: 'retry from durable local database' } }),
      );
      expect((await readFile(path, 'utf8')).trim().split('\n')).toHaveLength(2);
    } finally {
      child.kill();
      await child.exited;
    }
  });

  it('readers see only committed journal records while another installation appends', async () => {
    const relative = `conversations/${conversation}/messages.ndjson`;
    const records = Array.from({ length: 20 }, (_, index) =>
      journals.createRecord({
        id: randomUUID(),
        kind: 'message',
        aggregateId: conversation,
        aggregateGeneration: 1,
        sequence: 1,
        occurredAt: new Date(1_800_000_000_000 + index).toISOString(),
        author: { kind: 'user' },
        payload: { content: 'x'.repeat(32_768), index },
      }),
    );
    await journals.append(root, relative, records[0], { assignSequence: true });
    let finished = false;
    let observations = 0;
    const writer = (async () => {
      for (const record of records.slice(1)) await journals.append(root, relative, record, { assignSequence: true });
    })().finally(() => {
      finished = true;
    });
    while (!finished) {
      const sequences: number[] = [];
      await journals.readIncremental(root, relative, join(directory, `reader-${observations}.cursor`), (record) => {
        sequences.push(record.sequence);
      });
      expect(sequences).toEqual(sequences.map((_, index) => index + 1));
      observations++;
    }
    await writer;
    expect(observations).toBeGreaterThan(0);
    expect((await readFile(join(root, relative), 'utf8')).trim().split('\n')).toHaveLength(records.length);
  });

  it('exports child conversations under the parent subagents folder and reimports the parent link', async () => {
    const child = randomUUID();
    const grandchild = randomUUID();
    await a.query(
      'INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, archived, projectId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [child, 'Subagent', 'agent', 'chat', agentA, conversation, 0, projectA, '2026-09-19 12:00:00.000', '2026-09-19 12:00:00.000'],
    );
    await a.query(
      'INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, archived, projectId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [grandchild, 'Nested subagent', 'agent', 'chat', agentA, child, 0, projectA, '2026-09-19 12:00:30.000', '2026-09-19 12:00:30.000'],
    );
    const childMessage = await addTo(a, child, 'child work', '2026-09-19 12:03:00.000');
    const grandchildMessage = await addTo(a, grandchild, 'grandchild work', '2026-09-19 12:04:00.000');
    await add(a, 'parent work', '2026-09-19 12:02:00.000');
    // A legacy flat child directory must not survive once the canonical nested copy exists.
    await mkdir(join(root, 'conversations', child), { recursive: true });
    await writeFile(join(root, 'conversations', child, 'conversation.md'), 'legacy');
    await project(a, projectA);
    expect(await readFile(join(root, 'conversations', conversation, 'subagents', child, 'conversation.md'), 'utf8')).toContain(`id: "${child}"`);
    expect(await readFile(join(root, 'conversations', conversation, 'subagents', child, 'subagents', grandchild, 'conversation.md'), 'utf8')).toContain(
      `id: "${grandchild}"`,
    );
    await expect(readFile(join(root, 'conversations', child, 'conversation.md'))).rejects.toThrow();
    await load(b, projectB);
    expect((await b.query('SELECT parentConversationId FROM conversation_entity WHERE id = ?', [child]))[0].parentConversationId).toBe(conversation);
    expect((await b.query('SELECT parentConversationId FROM conversation_entity WHERE id = ?', [grandchild]))[0].parentConversationId).toBe(child);
    expect((await b.query('SELECT content FROM message_entity WHERE id = ?', [childMessage]))[0].content).toBe(JSON.stringify('child work'));
    expect((await b.query('SELECT content FROM message_entity WHERE id = ?', [grandchildMessage]))[0].content).toBe(JSON.stringify('grandchild work'));
  });

  it('keeps newer metadata when an older replica exports and observes the update without recreation', async () => {
    await project(a, projectA);
    await load(b, projectB);
    await b.query('UPDATE conversation_entity SET title = ?, updatedAt = ?, portableMetadataUpdatedAt = ?, portableMetadataDirty = 1', [
      'New from B',
      '2026-09-19 12:02:00.000',
      '2026-09-19 12:02:00.000',
    ]);
    await project(b, projectB);
    await project(a, projectA);
    await load(a, projectA);
    expect((await a.query('SELECT title, targetId FROM conversation_entity'))[0]).toEqual({ title: 'New from B', targetId: agentA });
  });
});
