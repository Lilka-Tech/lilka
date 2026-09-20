import { afterEach, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { IngestProjectHistoryUseCase, type ProjectHistoryOrigin } from '@/server/lilka/knowledge-labs/domain/use-cases/ingest-project-history.use-case';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy();
});

async function makeDb() {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE conversation_entity(id text PRIMARY KEY, title text, projectId text)');
  await db.query(
    'CREATE TABLE message_entity(id text PRIMARY KEY, conversationId text, role text, content text, contextExcluded integer DEFAULT 0, createdAt text)',
  );
  await db.query('CREATE TABLE chronicle_entity(id text PRIMARY KEY, scopeType text, scopeId text, localDate text, summary text, entries text)');
  return db;
}

function makeSourceStore() {
  const sources: Array<{
    id: string;
    labId: string;
    name: string;
    content: string | null;
    contentHash: string | null;
    status: string;
    metadata: Record<string, unknown> | null;
  }> = [];
  let counter = 0;
  const computeHash = (content: string) => {
    const h = new Bun.CryptoHasher('sha256');
    h.update(content);
    return h.digest('hex');
  };
  return {
    sources,
    ensureDefaultLab: { ensureForProject: mock(async () => 'lab-1'), findDefaultLabId: mock(async () => 'lab-1') },
    addSource: {
      execute: mock(async (input: { labId: string; name: string; content?: string | null; metadata?: Record<string, unknown> | null }) => {
        const id = `src-${++counter}`;
        sources.push({
          id,
          labId: input.labId,
          name: input.name,
          content: input.content ?? null,
          contentHash: null,
          status: 'pending',
          metadata: input.metadata ?? null,
        });
        return { id };
      }),
    },
    processSource: {
      execute: mock(async (id: string) => {
        const source = sources.find((s) => s.id === id);
        if (source) {
          source.contentHash = source.content ? computeHash(source.content) : null;
          source.status = 'ready';
        }
      }),
    },
    sourceRepository: {
      findByLabId: mock(async (labId: string) => sources.filter((s) => s.labId === labId)),
      update: mock(async (id: string, data: { content?: string | null; status?: string }) => {
        const source = sources.find((s) => s.id === id);
        if (source) {
          if (data.content !== undefined) source.content = data.content;
          if (data.status !== undefined) source.status = data.status;
        }
        return source;
      }),
    },
  };
}

function build(db: DataSource, store: ReturnType<typeof makeSourceStore>) {
  const logger = { info: () => {}, warn: () => {}, error: () => {} } as never;
  return new IngestProjectHistoryUseCase(
    logger,
    db,
    store.ensureDefaultLab as never,
    store.addSource as never,
    store.processSource as never,
    store.sourceRepository as never,
  );
}

it('creates derived TEXT sources marked by origin/sourceRefId and dedups on re-run', async () => {
  const db = await makeDb();
  await db.query("INSERT INTO conversation_entity VALUES('c1','Hello','p1')");
  await db.query("INSERT INTO message_entity VALUES('m1','c1','user','How do I deploy?',0,'2026-01-01T00:00:00Z')");
  await db.query("INSERT INTO message_entity VALUES('m2','c1','assistant','Use the pipeline.',0,'2026-01-01T00:01:00Z')");
  await db.query("INSERT INTO chronicle_entity VALUES('ch1','project','p1','2026-01-01','Daily summary','[{\"text\":\"did work\"}]')");

  const store = makeSourceStore();
  const useCase = build(db, store);

  const first = await useCase.execute({ projectId: 'p1' as never });
  expect(first.labId).toBe('lab-1');
  expect(first.created).toBe(2);
  expect(first.processed).toBe(2);

  const conv = store.sources.find((s) => s.metadata?.origin === 'conversation');
  const chron = store.sources.find((s) => s.metadata?.origin === 'chronicle');
  expect(conv?.metadata?.sourceRefId).toBe('c1');
  expect(conv?.content).toContain('How do I deploy?');
  expect(conv?.content).toContain('Use the pipeline.');
  expect(chron?.metadata?.sourceRefId).toBe('ch1');
  expect(chron?.content).toContain('did work');

  const second = await useCase.execute({ projectId: 'p1' as never });
  expect(second.created).toBe(0);
  expect(second.updated).toBe(0);
  expect(second.skipped).toBe(2);
  expect(store.sources.length).toBe(2);
});

it('refreshes a changed conversation instead of duplicating it', async () => {
  const db = await makeDb();
  await db.query("INSERT INTO conversation_entity VALUES('c1','Hello','p1')");
  await db.query("INSERT INTO message_entity VALUES('m1','c1','user','first',0,'2026-01-01T00:00:00Z')");
  const store = makeSourceStore();
  const useCase = build(db, store);

  await useCase.execute({ projectId: 'p1' as never });
  expect(store.sources.length).toBe(1);

  await db.query("INSERT INTO message_entity VALUES('m2','c1','assistant','second',0,'2026-01-01T00:02:00Z')");
  const result = await useCase.execute({ projectId: 'p1' as never });
  expect(result.created).toBe(0);
  expect(result.updated).toBe(1);
  expect(store.sources.length).toBe(1);
  expect(store.sources[0].content).toContain('second');
});

it('respects the origins filter (chronicle only)', async () => {
  const db = await makeDb();
  await db.query("INSERT INTO conversation_entity VALUES('c1','Hello','p1')");
  await db.query("INSERT INTO message_entity VALUES('m1','c1','user','hi',0,'2026-01-01T00:00:00Z')");
  await db.query("INSERT INTO chronicle_entity VALUES('ch1','project','p1','2026-01-01','Summary',NULL)");
  const store = makeSourceStore();
  const useCase = build(db, store);

  const result = await useCase.execute({ projectId: 'p1' as never, origins: ['chronicle'] as ProjectHistoryOrigin[] });
  expect(result.created).toBe(1);
  expect(store.sources.every((s) => s.metadata?.origin === 'chronicle')).toBe(true);
});
