import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { GmailConnector } from '@/server/lilka/connectors/domain/providers/gmail.connector';
import { KnowledgeChunkEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-chunk.entity';
import { KnowledgeIngestionJobEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-ingestion-job.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';
import { KnowledgeSourceVersionEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source-version.entity';
import { EntityExtractorService } from '@/server/lilka/knowledge-labs/domain/services/entity-extractor.service';
import { KnowledgeGraphService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-graph.service';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';
import { ProcessKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/process-knowledge-source.use-case';
import { RemoveKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/remove-knowledge-source.use-case';
import { KnowledgeChunkRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-chunk.repository.adapter';
import { KnowledgeConnectorReaderAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-connector-reader.adapter';
import { KnowledgeSourceRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-source.repository.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKA_SQLITE_ENTITIES } from '../../../shared/lilka-sqlite-test-db';

let db: DataSource;
let sources: KnowledgeSourceRepositoryAdapter;
let chunks: KnowledgeChunkRepositoryAdapter;
let lab: KnowledgeLabEntity;
const logger = { info() {}, error() {}, debug() {} } as never;
beforeAll(async () => {
  db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true });
  await db.initialize();
  await db.query(
    'CREATE VIRTUAL TABLE knowledge_chunk_fts USING fts5(chunkId UNINDEXED, labId UNINDEXED, sourceId UNINDEXED, sourceVersionId UNINDEXED, content, heading)',
  );
  const project = await db.getRepository(ProjectEntity).save({ name: 'Ingestion lifecycle' });
  lab = await db.getRepository(KnowledgeLabEntity).save({ projectId: project.id, name: 'Lifecycle' });
  sources = new KnowledgeSourceRepositoryAdapter(db.getRepository(KnowledgeSourceEntity), logger);
  chunks = new KnowledgeChunkRepositoryAdapter(db.getRepository(KnowledgeChunkEntity), logger);
}, 30_000);
afterAll(async () => {
  if (db?.isInitialized) await db.destroy();
});
function processor(
  extract: (source: KnowledgeSourceEntity) => Promise<{ content: string; parser: string; metadata: object }>,
  embedMany: () => Promise<null> = async () => null,
) {
  return new ProcessKnowledgeSourceUseCase(
    logger,
    sources,
    chunks,
    { extract } as never,
    { embedMany, model: 'none' } as never,
    new EntityExtractorService(),
    new KnowledgeGraphService(db),
    { ensureConfigured: async () => ({ rebuilt: false }), upsert: async () => undefined, deleteChunks: async () => undefined } as never,
    db.getRepository(KnowledgeSourceVersionEntity),
    db.getRepository(KnowledgeIngestionJobEntity),
  );
}
async function source(name: string) {
  return sources.create({ labId: lab.id, name, sourceType: 'text' as never, content: 'INITIAL_MARKER_7391', status: 'pending' as never });
}
const extract = async (value: KnowledgeSourceEntity) => ({ content: value.content ?? '', parser: 'text', metadata: {} });
test('same content preserves citation IDs and a new published version retains historical chunks', async () => {
  const item = await source('History');
  const process = processor(extract);
  await process.execute(item.id);
  const first = await chunks.findBySourceId(item.id);
  expect(first).toHaveLength(1);
  await process.execute(item.id);
  expect((await chunks.findBySourceId(item.id)).map((x) => x.id)).toEqual(first.map((x) => x.id));
  expect(await db.getRepository(KnowledgeSourceVersionEntity).countBy({ sourceId: item.id })).toBe(1);
  await sources.update(item.id, { content: 'REPLACEMENT_MARKER_8872' });
  await process.execute(item.id);
  const versions = await db.getRepository(KnowledgeSourceVersionEntity).findBy({ sourceId: item.id });
  expect(versions).toHaveLength(2);
  expect(versions.some((x) => x.previousVersionId === first[0].sourceVersionId)).toBeTrue();
  expect((await chunks.findById(first[0].id)).content).toBe('INITIAL_MARKER_7391');
  const active = await db.query('SELECT content FROM knowledge_chunk_fts WHERE sourceId=?', [item.id]);
  expect(active).toEqual([{ content: 'REPLACEMENT_MARKER_8872' }]);
});
test('empty re-extraction keeps the previous published version searchable and records a failed job', async () => {
  const item = await source('Empty replacement');
  await processor(extract).execute(item.id);
  const old = await sources.findById(item.id);
  await processor(async () => ({ content: '', parser: 'text', metadata: {} })).execute(item.id);
  const current = await sources.findById(item.id);
  expect(current.status).toBe('ready');
  expect(current.publishedVersionId).toBe(old.publishedVersionId);
  expect(await chunks.search({ labId: lab.id, query: 'INITIAL_MARKER_7391' })).not.toHaveLength(0);
  expect((await db.getRepository(KnowledgeIngestionJobEntity).findBy({ sourceId: item.id })).some((x) => x.status === 'failed')).toBeTrue();
});
test('removing a source during extraction cannot resurrect it or publish cancelled work', async () => {
  const item = await source('Cancelled extraction');
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const running = processor(async (value) => {
    entered();
    await waiting;
    return extract(value);
  }).execute(item.id);
  await started;
  try {
    await new RemoveKnowledgeSourceUseCase(logger, sources, db).execute(item.id);
  } finally {
    release();
  }
  await running;
  expect((await sources.findById(item.id)).status).toBe('disabled');
  expect(await chunks.findBySourceId(item.id)).toHaveLength(0);
  expect((await db.getRepository(KnowledgeIngestionJobEntity).findBy({ sourceId: item.id })).map((x) => x.status)).toEqual(['cancelled']);
  expect(await db.query('SELECT chunkId FROM knowledge_chunk_fts WHERE sourceId=?', [item.id])).toEqual([]);
});

test('removing during embedding also blocks the final publication and retires the unfinished version', async () => {
  const item = await source('Cancelled indexing');
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const running = processor(extract, async () => {
    entered();
    await waiting;
    return null;
  }).execute(item.id);
  await started;
  try {
    await new RemoveKnowledgeSourceUseCase(logger, sources, db).execute(item.id);
  } finally {
    release();
  }
  await running;
  expect((await sources.findById(item.id)).status).toBe('disabled');
  expect(await chunks.findBySourceId(item.id)).toHaveLength(0);
  expect((await db.getRepository(KnowledgeIngestionJobEntity).findBy({ sourceId: item.id })).map((x) => x.status)).toEqual(['cancelled']);
  expect((await db.getRepository(KnowledgeSourceVersionEntity).findBy({ sourceId: item.id })).map((x) => x.status)).toEqual(['disabled']);
});

test('configured connector read paginates at most100 pages through real HTTP and publishes; write tool is never called', async () => {
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    const url = new URL(request.url!, 'http://fixture');
    const page = Number(url.searchParams.get('pageToken') ?? 1);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ items: [`CONNECTOR_PAGE_${page}`], nextPageToken: String(page + 1) }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No listener');
  try {
    const provider = new GmailConnector(logger);
    (provider as unknown as { gmailFetch: (method: string, path: string) => Promise<unknown> }).gmailFetch = async (method, path) => {
      expect(method).toBe('GET');
      return (await fetch(`http://127.0.0.1:${address.port}${path}`, { method })).json();
    };
    const connector = new KnowledgeConnectorReaderAdapter({
      getToolDefinitionsForConnector: async (id: string) => {
        expect(id).toBe('owned-connector');
        return provider.getToolDefinitions({ connectorId: id, accessToken: 'fixture-unused' });
      },
    } as never);
    const extractor = new KnowledgeSourceExtractorService(db, connector);
    const process = processor((value) => extractor.extract(value));
    const metadata = {
      connectorId: 'owned-connector',
      toolName: 'gmail_list_messages',
      pagination: { cursorArgument: 'pageToken', cursorPath: 'nextPageToken', maxPages: 1000 },
    };
    const item = await sources.create({ labId: lab.id, name: 'Connector pages', sourceType: 'connector' as never, metadata, status: 'pending' as never });
    await process.execute(item.id);
    expect(requests).toBe(100);
    expect((await sources.findById(item.id)).status).toBe('ready');
    const version = await db.getRepository(KnowledgeSourceVersionEntity).findOneByOrFail({ sourceId: item.id });
    expect(version.metadata).toMatchObject({ pageCount: 100, checkpoint: '101' });
    expect((await chunks.search({ labId: lab.id, query: 'CONNECTOR_PAGE_100' })).some((chunk) => chunk.sourceId === item.id)).toBeTrue();
    const denied = await sources.create({
      labId: lab.id,
      name: 'Denied connector write',
      sourceType: 'connector' as never,
      metadata: { ...metadata, toolName: 'gmail_reply_message' },
      status: 'pending' as never,
    });
    await process.execute(denied.id);
    expect((await sources.findById(denied.id)).status).toBe('failed');
    expect(requests).toBe(100);
    expect(await chunks.findBySourceId(denied.id)).toHaveLength(0);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});
