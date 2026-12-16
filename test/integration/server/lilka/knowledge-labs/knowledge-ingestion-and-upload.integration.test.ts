import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import JSZip from 'jszip';
import { DataSource } from 'typeorm';
import { GmailConnector } from '@/server/lilka/connectors/domain/providers/gmail.connector';
import { KnowledgeChunkEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-chunk.entity';
import { KnowledgeIngestionJobEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-ingestion-job.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';
import { KnowledgeSourceVersionEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source-version.entity';
import { KNOWLEDGE_MAX_SOURCE_BYTES } from '@/server/lilka/knowledge-labs/domain/knowledge-source-limits';
import { EntityExtractorService } from '@/server/lilka/knowledge-labs/domain/services/entity-extractor.service';
import { KnowledgeGraphService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-graph.service';
import { KnowledgeReconciliationService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-reconciliation.service';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';
import { KnowledgeUploadAttemptService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-upload-attempt.service';
import { ProcessKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/process-knowledge-source.use-case';
import { RemoveKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/remove-knowledge-source.use-case';
import { KnowledgeUploadController } from '@/server/lilka/knowledge-labs/inbound/controllers/knowledge-upload.controller';
import { KnowledgeChunkRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-chunk.repository.adapter';
import { KnowledgeConnectorReaderAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-connector-reader.adapter';
import { KnowledgeSourceRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-source.repository.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { createLilkaSqliteDataSource, LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

describe('Knowledge source extractor boundaries', () => {
  let root: string;
  let extractor: KnowledgeSourceExtractorService;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-extract-boundaries-'));
    extractor = new KnowledgeSourceExtractorService({ query: async () => [{ localFolderPath: root }] } as never, {} as never);
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  const extract = (name: string) => extractor.extract({ sourceType: 'file', uri: name, labId: 'lab' } as never);
  const extractRepo = (uri: string) => extractor.extract({ sourceType: 'repository', uri, labId: 'lab' } as never);

  async function repository(name: string) {
    const folder = join(root, name);
    await mkdir(folder);
    const init = Bun.spawnSync(['git', 'init', '--quiet', folder]);
    expect(init.exitCode).toBe(0);
    return folder;
  }

  test('rejects invalid UTF-8 rather than publishing replacement characters', async () => {
    await writeFile(join(root, 'invalid.txt'), Buffer.from([0x61, 0xc3, 0x28]));
    await expect(extract('invalid.txt')).rejects.toThrow();
  });

  test('limits expanded Office documents even when the compressed file is small', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', `<document>${'x'.repeat(26 * 1024 * 1024)}</document>`);
    await writeFile(join(root, 'expanded.docx'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    await expect(extract('expanded.docx')).rejects.toThrow('25 MiB');
  });

  test('extracts numbered slides in presentation order', async () => {
    const zip = new JSZip();
    for (const n of [1, 2, 10]) zip.file(`ppt/slides/slide${n}.xml`, `<slide>SLIDE_${n}_END</slide>`);
    await writeFile(join(root, 'slides.pptx'), await zip.generateAsync({ type: 'nodebuffer' }));
    const result = await extract('slides.pptx');
    expect(result.content.indexOf('SLIDE_2_END')).toBeLessThan(result.content.indexOf('SLIDE_10_END'));
  });

  test('rejects repository file-count and byte limits explicitly instead of silently dropping eligible files', async () => {
    const folder = await repository('many-files');
    for (let offset = 0; offset < 2001; offset += 50)
      await Promise.all(Array.from({ length: Math.min(50, 2001 - offset) }, (_, n) => writeFile(join(folder, `${offset + n}.txt`), 'marker')));
    await expect(extractRepo(folder).then(() => undefined)).rejects.toThrow('2000');
  }, 15000);

  test('rejects an oversized eligible repository file', async () => {
    const large = await repository('large-file');
    await writeFile(join(large, 'large.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
    await expect(extractRepo(large).then(() => undefined)).rejects.toThrow('2 MiB');
  });

  test('rejects a repository above the total byte budget', async () => {
    const total = await repository('large-total');
    for (let i = 0; i < 14; i++) await writeFile(join(total, `${i}.txt`), 'x'.repeat(2 * 1024 * 1024));
    await expect(extractRepo(total).then(() => undefined)).rejects.toThrow('25 MiB');
  }, 15000);

  test('rejects repository symlinks outside the selected worktree and direct paths outside the project', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'lilka-knowledge-outside-'));
    try {
      const target = join(outside, 'private.txt');
      await writeFile(target, 'PRIVATE_DO_NOT_READ');
      const folder = await repository('symlink');
      await symlink(target, join(folder, 'escape.txt'));
      await expect(extractRepo(folder).then(() => undefined)).rejects.toThrow('escapes');
      await expect(extractor.extract({ sourceType: 'file', uri: target, labId: 'lab' } as never)).rejects.toThrow('escapes');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test('rejects PDFs above the supported page limit without publishing a truncated document', async () => {
    const count = 501;
    const stream = 'BT /F1 12 Tf 72 720 Td (PAGE_LIMIT) Tj ET';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${i + 5} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ...Array.from({ length: count }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'),
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const [i, value] of objects.entries()) {
      offsets.push(Buffer.byteLength(pdf));
      pdf += `${i + 1} 0 obj\n${value}\nendobj\n`;
    }
    const xref = Buffer.byteLength(pdf);
    pdf +=
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
      offsets
        .slice(1)
        .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join('') +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    await writeFile(join(root, 'many-pages.pdf'), pdf);
    await expect(extract('many-pages.pdf').then(() => undefined)).rejects.toThrow('500');
  }, 15000);

  test('reads valid repositories with spaces, Unicode and newlines in file names', async () => {
    const folder = await repository('valid-repo');
    await writeFile(join(folder, 'nome á com espaço\nlinha.txt'), 'REPO_VALID_7391');
    const result = await extractRepo(folder);
    expect(result.metadata.fileCount).toBe(1);
    expect(result.content).toContain('REPO_VALID_7391');
  });

  test('reports the missing local OCR dependency clearly', async () => {
    await writeFile(join(root, 'ocr.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const previous = process.env.PATH;
    process.env.PATH = root;
    try {
      await expect(extract('ocr.png')).rejects.toThrow('Local OCR requires Tesseract');
    } finally {
      process.env.PATH = previous;
    }
  });
});

describe('Knowledge ingestion lifecycle', () => {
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
    extractFn: (source: KnowledgeSourceEntity) => Promise<{ content: string; parser: string; metadata: object }>,
    embedMany: () => Promise<null> = async () => null,
  ) {
    return new ProcessKnowledgeSourceUseCase(
      logger,
      sources,
      chunks,
      { extract: extractFn } as never,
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

  const extractText = async (value: KnowledgeSourceEntity) => ({ content: value.content ?? '', parser: 'text', metadata: {} });

  test('same content preserves citation IDs and a new published version retains historical chunks', async () => {
    const item = await source('History');
    const process = processor(extractText);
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
    await processor(extractText).execute(item.id);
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
      return extractText(value);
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
    const running = processor(extractText, async () => {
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

  test('configured connector read paginates at most 100 pages through real HTTP and publishes; write tool is never called', async () => {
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
      const extractorService = new KnowledgeSourceExtractorService(db, connector);
      const process = processor((value) => extractorService.extract(value));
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
});

describe('Knowledge upload HTTP boundary', () => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const labId = '00000000-0000-4000-8000-000000000002';
  const server = Fastify();
  let directory: string;
  let outside: string;
  let base: string;
  let persisted = 0;
  let failPersistence = false;
  let uploadPrincipal = { id: 'local-owner', offline: true };
  let projectOwner: string | null = null;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'lilka-knowledge-http-'));
    outside = await mkdtemp(join(tmpdir(), 'lilka-knowledge-http-outside-'));
    server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    const controller = new KnowledgeUploadController(
      { httpAdapter: { getInstance: () => server } } as never,
      { query: async () => [{ localFolderPath: directory, ownerId: projectOwner }] } as never,
      {
        assertLabInProject: async (lab: string, project: string) => {
          if (lab !== labId || project !== projectId) throw Object.assign(new Error('Lab is outside project'), { statusCode: 403 });
        },
      } as never,
      {
        execute: async (input: { name: string }) => {
          if (failPersistence) throw new Error('Database unavailable');
          persisted++;
          return { id: 'source', name: input.name, status: 'pending' };
        },
      } as never,
      { capturePrincipal: async () => uploadPrincipal } as never,
    );
    controller.onModuleInit();
    base = await server.listen({ host: '127.0.0.1', port: 0 });
  });

  afterAll(async () => {
    await server.close();
    await Promise.all([directory, outside].filter(Boolean).map((path) => rm(path, { recursive: true, force: true })));
  });

  async function upload(filename: string, body: string | Uint8Array, project = projectId) {
    return fetch(`${base}/api/knowledge/projects/${project}/labs/${labId}/upload?filename=${filename}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
    });
  }

  test('actual HTTP enforces type/size/scope and cleans failed writes without modifying a valid file', async () => {
    const expectedBytes = Buffer.from('HTTP_VALID_7391 á🧪'.padEnd(576, 'x'));
    const valid = await upload('notes.txt', expectedBytes.toString());
    expect(valid.status).toBe(201);
    const uploadDir = join(directory, '.agents', 'knowledges', 'uploads', labId);
    const files = await readdir(uploadDir);
    expect(files).toHaveLength(1);
    expect(await readFile(join(uploadDir, files[0]!))).toEqual(expectedBytes);
    for (const [filename, body] of [
      ['fake.pdf', 'ordinary text'],
      ['payload.exe', 'ordinary text'],
      ['empty.txt', ''],
      ['large.txt', Buffer.alloc(KNOWLEDGE_MAX_SOURCE_BYTES + 1, 0x78)],
    ] as const) {
      const result = await upload(filename, body);
      expect([413, 422]).toContain(result.status);
      await result.text();
      expect(await readdir(uploadDir)).toEqual(files);
    }
    const cross = await upload('cross.txt', 'foreign', '00000000-0000-4000-8000-000000000003');
    expect(cross.status).toBe(403);
    await cross.text();
    failPersistence = true;
    const failed = await upload('rollback.txt', 'valid');
    expect(failed.status).toBe(422);
    const failure = await failed.text();
    expect(failure).toContain('Unable to store this source');
    expect(failure).not.toContain('Database unavailable');
    expect(await readdir(uploadDir)).toEqual(files);
    expect(persisted).toBe(1);
    await valid.text();
  });

  test('ownership is enforced even when upload retry header is omitted', async () => {
    projectOwner = 'another-account';
    uploadPrincipal = { id: 'active-account', offline: false };
    const response = await upload('unauthorized.txt', 'must never be published');
    expect(response.status).toBe(403);
    expect(persisted).toBe(1);
    projectOwner = null;
    uploadPrincipal = { id: 'local-owner', offline: true };
  });

  test('actual HTTP rejects a symlink outside the configured project without writing outside', async () => {
    await rm(join(directory, '.agents'), { recursive: true, force: true });
    await symlink(outside, join(directory, '.agents'));
    const result = await upload('outside.txt', 'must not be written');
    expect(result.status).toBe(403);
    await result.text();
    expect(await readdir(outside)).toEqual([]);
    expect(persisted).toBe(1);
  });
});

describe('Knowledge upload retry idempotency', () => {
  let dbDirectory: string;
  let db: DataSource;
  let directory: string;
  let fail = false;
  let principal = 'local-owner';
  const labId = randomUUID();
  let service: KnowledgeUploadAttemptService;

  beforeAll(async () => {
    dbDirectory = mkdtempSync(join(tmpdir(), 'lilka-upload-retry-db-'));
    db = createLilkaSqliteDataSource();
    db.setOptions({ database: join(dbDirectory, 'test.sqlite') });
    await db.initialize();
    await db.query('PRAGMA foreign_keys=OFF');
    directory = await mkdtemp(join(tmpdir(), 'lilka-upload-retry-'));
    service = new KnowledgeUploadAttemptService(
      db,
      { execute: async () => ({ id: principal, activeAccountId: null }) } as never,
      {
        execute: async (input: object) => {
          const source = await db.getRepository(KnowledgeSourceEntity).save({ ...input, status: 'pending' } as never);
          if (fail) throw new Error('simulated persistence failure after insertion');
          return source;
        },
      } as never,
    );
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (directory) await rm(directory, { recursive: true, force: true });
    if (dbDirectory) await rm(dbDirectory, { recursive: true, force: true });
  });

  async function uploadAttempt(id: string, bytes = 'same bytes', scope = labId) {
    const temporaryPath = join(directory, `${randomUUID()}.partial`);
    await writeFile(temporaryPath, bytes);
    try {
      return await service.publish({
        attemptId: id,
        principal: await service.capturePrincipal(),
        projectId: randomUUID() as never,
        labId: scope as never,
        originalName: 'notes.txt',
        safeName: 'notes.txt',
        mimeType: 'text/plain',
        size: Buffer.byteLength(bytes),
        fileHash: createHash('sha256').update(bytes).digest('hex'),
        temporaryPath,
        uploadDir: directory,
        assertScope: async () => {},
      });
    } finally {
      await rm(temporaryPath, { force: true });
    }
  }

  test('lost response and concurrent retries return one durable source and one managed file', async () => {
    const id = randomUUID();
    const first = await uploadAttempt(id);
    const retries = await Promise.all(Array.from({ length: 5 }, () => uploadAttempt(id)));
    expect(retries.every((result) => result.replayed && result.source.id === first.source.id)).toBe(true);
    expect(await db.getRepository(KnowledgeSourceEntity).count()).toBe(1);
    expect(await readdir(directory)).toHaveLength(1);
    await expect(uploadAttempt(id, 'different bytes')).rejects.toThrow('different file');
    await db.getRepository(KnowledgeSourceEntity).update(first.source.id, { status: 'disabled' as never });
    await expect(uploadAttempt(id)).rejects.toThrow('previous upload was removed');
  });

  test('failed publication rolls back source and retains a fingerprint-bound file for safe retry', async () => {
    const id = randomUUID();
    fail = true;
    const before = await db.getRepository(KnowledgeSourceEntity).count();
    await expect(uploadAttempt(id, 'retry bytes')).rejects.toThrow('simulated persistence');
    expect(await db.getRepository(KnowledgeSourceEntity).count()).toBe(before);
    expect(await readdir(directory)).toHaveLength(2);
    fail = false;
    await expect(uploadAttempt(id, 'changed bytes')).rejects.toThrow('different file');
    const result = await uploadAttempt(id, 'retry bytes');
    expect(result.replayed).toBe(false);
    expect((await uploadAttempt(id, 'retry bytes')).source.id).toBe(result.source.id);
  });

  test('attempt identity is separated by principal and lab', async () => {
    const id = randomUUID();
    const first = await uploadAttempt(id);
    principal = 'another-local-owner';
    const second = await uploadAttempt(id);
    const third = await uploadAttempt(id, 'same bytes', randomUUID());
    expect(new Set([first.source.id, second.source.id, third.source.id]).size).toBe(3);
  });

  test('a second SQLite connection can finish a rolled-back pending publication without delayed unlink', async () => {
    const id = randomUUID();
    fail = true;
    await expect(uploadAttempt(id, 'cross connection bytes')).rejects.toThrow('simulated persistence');
    fail = false;
    const other = new DataSource({ ...db.options, synchronize: false });
    await other.initialize();
    await other.query('PRAGMA foreign_keys=OFF');
    try {
      const second = new KnowledgeUploadAttemptService(
        other,
        { execute: async () => ({ id: principal, activeAccountId: null }) } as never,
        {
          execute: async (input: object) => other.getRepository(KnowledgeSourceEntity).save({ ...input, status: 'pending' } as never),
        } as never,
      );
      const bytes = 'cross connection bytes';
      const temporaryPath = join(directory, `${randomUUID()}.partial`);
      await writeFile(temporaryPath, bytes);
      try {
        const result = await second.publish({
          attemptId: id,
          principal: await second.capturePrincipal(),
          projectId: randomUUID() as never,
          labId: labId as never,
          originalName: 'notes.txt',
          safeName: 'notes.txt',
          mimeType: 'text/plain',
          size: Buffer.byteLength(bytes),
          fileHash: createHash('sha256').update(bytes).digest('hex'),
          temporaryPath,
          uploadDir: directory,
          assertScope: async () => {},
        });
        expect((await uploadAttempt(id, bytes)).source.id).toBe(result.source.id);
        expect(await Bun.file(result.source.uri!).text()).toBe(bytes);
      } finally {
        await rm(temporaryPath, { force: true });
      }
    } finally {
      await other.destroy();
    }
  });
});

describe('Knowledge restart recovery', () => {
  test('recovers a dead local owner before lease expiry without interrupting a live owner or losing published search', async () => {
    const child = Bun.spawn([process.execPath, '-e', 'process.exit(0)']);
    await child.exited;
    const db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [] });
    await db.initialize();
    try {
      await db.query(
        'CREATE TABLE knowledge_ingestion_job_entity (id TEXT,sourceId TEXT,sourceVersionId TEXT,status TEXT,stage TEXT,errorMessage TEXT,leaseOwner TEXT,leaseExpiresAt TEXT)',
      );
      await db.query('CREATE TABLE knowledge_source_entity (id TEXT,status TEXT,publishedVersionId TEXT,syncEnabled INTEGER)');
      await db.query('CREATE TABLE knowledge_source_version_entity (id TEXT,status TEXT,errorMessage TEXT)');
      await db.query("INSERT INTO knowledge_source_entity VALUES ('dead','indexing','published',1),('live','indexing',NULL,1)");
      await db.query("INSERT INTO knowledge_source_version_entity VALUES ('unfinished','indexing',NULL),('published','ready',NULL)");
      const future = new Date(Date.now() + 600000).toISOString();
      await db.query(
        "INSERT INTO knowledge_ingestion_job_entity VALUES ('dead-job','dead','unfinished','running','indexing',NULL,?,?),('live-job','live',NULL,'running','indexing',NULL,?,?)",
        [`local:${child.pid}`, future, `local:${process.pid}`, future],
      );
      await new KnowledgeReconciliationService(
        db,
        { getConfig: async () => null } as never,
        { model: 'fixture-model' } as never,
        { info() {}, warn() {} } as never,
      ).onModuleInit();
      expect((await db.query("SELECT status,stage,leaseOwner FROM knowledge_ingestion_job_entity WHERE id='dead-job'"))[0]).toEqual({
        status: 'failed',
        stage: 'recovered',
        leaseOwner: null,
      });
      expect((await db.query("SELECT status FROM knowledge_ingestion_job_entity WHERE id='live-job'"))[0].status).toBe('running');
      expect((await db.query("SELECT status FROM knowledge_source_entity WHERE id='dead'"))[0].status).toBe('ready');
      expect((await db.query("SELECT status FROM knowledge_source_entity WHERE id='live'"))[0].status).toBe('indexing');
      expect((await db.query("SELECT status FROM knowledge_source_version_entity WHERE id='unfinished'"))[0].status).toBe('failed');
      expect((await db.query("SELECT status FROM knowledge_source_version_entity WHERE id='published'"))[0].status).toBe('ready');
    } finally {
      await db.destroy();
    }
  });
});
