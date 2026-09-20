import { expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { SqliteVecExtensionService } from '@/server/lilka/database/sqlite-vec.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { KnowledgeChunkEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-chunk.entity';
import { KnowledgeIngestionJobEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-ingestion-job.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';
import { KnowledgeSourceVersionEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source-version.entity';
import { EntityExtractorService } from '@/server/lilka/knowledge-labs/domain/services/entity-extractor.service';
import { KnowledgeGraphService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-graph.service';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';
import { KnowledgeVectorStoreService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service';
import { LocalEmbeddingProviderService } from '@/server/lilka/knowledge-labs/domain/services/local-embedding-provider.service';
import { AddKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeLabUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/create-knowledge-lab.use-case';
import { ProcessKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/process-knowledge-source.use-case';
import { RemoveKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/remove-knowledge-source.use-case';
import { KnowledgeChunkRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-chunk.repository.adapter';
import { KnowledgeLabRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-lab.repository.adapter';
import { KnowledgeSourceRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-source.repository.adapter';
import { VectorExtensionAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/vector-extension.adapter';
import { KnowledgeV2MigrationSeed } from '@/server/lilka/knowledge-labs/outbound/seed/knowledge-v2-migration.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../shared/lilka-sqlite-test-db';

const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
async function installation(name: string) {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true }).initialize();
  await new KnowledgeV2MigrationSeed(db, logger).onModuleInit();
  const project = await db.getRepository(ProjectEntity).save({ name });
  const labs = new KnowledgeLabRepositoryAdapter(db.getRepository(KnowledgeLabEntity), logger);
  const sources = new KnowledgeSourceRepositoryAdapter(db.getRepository(KnowledgeSourceEntity), logger);
  const chunks = new KnowledgeChunkRepositoryAdapter(db.getRepository(KnowledgeChunkEntity), logger);
  const embeddings = new LocalEmbeddingProviderService();
  const graph = new KnowledgeGraphService(db);
  const vector = new KnowledgeVectorStoreService(db, new VectorExtensionAdapter(new SqliteVecExtensionService(db, logger)), logger);
  const extractor = new KnowledgeSourceExtractorService(db, { tools: async () => [] });
  const process = new ProcessKnowledgeSourceUseCase(
    logger,
    sources,
    chunks,
    extractor,
    embeddings,
    new EntityExtractorService(),
    graph,
    vector,
    db.getRepository(KnowledgeSourceVersionEntity),
    db.getRepository(KnowledgeIngestionJobEntity),
  );
  const remove = new RemoveKnowledgeSourceUseCase(logger, sources, db);
  return {
    db,
    project,
    labs,
    sources,
    chunks,
    process,
    extractor,
    remove,
    create: new CreateKnowledgeLabUseCase(logger, labs),
    add: new AddKnowledgeSourceUseCase(logger, sources, labs, db),
    retrieval: new KnowledgeRetrievalService(db, embeddings, vector, graph),
    sharing: new KnowledgePortableService(db, labs, process, remove),
  };
}

test('independent Knowledge databases share definitions and rebuild retrieval, retaining private history and rejecting conflicts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-knowledge-sharing-'));
  const oldDataDir = process.env.LILKA_DATA_DIR,
    oldEmbeddings = process.env.LILKA_EMBEDDING_BASE_URL;
  process.env.LILKA_DATA_DIR = join(root, 'private');
  process.env.LILKA_EMBEDDING_BASE_URL = 'http://127.0.0.1:9';
  const shared = join(root, 'workspace', '.agents');
  await new PortableFilesystem().ensureRoot(shared);
  const a = await installation('Knowledge A'),
    b = await installation('Knowledge B');
  try {
    const labA = await a.create.execute({ projectId: a.project.id, name: 'Shared handbook', tags: ['release'], description: 'Shared source authority' });
    const privateLabA = await a.db.getRepository(KnowledgeLabEntity).save({ projectId: a.project.id, isDefault: true, name: 'Private derived history' });
    const sourceA = await a.add.execute({
      labId: labA.id,
      name: 'Release policy',
      sourceType: KnowledgeSourceType.TEXT,
      content: 'Cobalt deploys from the release branch.',
      metadata: {
        category: 'operations',
        apiKey: 'PRIVATE_CREDENTIAL',
        nested: { environment: { PRIVATE_ENV: 'PRIVATE_NESTED_ENV' }, authorization: 'PRIVATE_AUTH', provenance: 'release-doc' },
      },
    });
    const extraction = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const originalExtract = a.extractor.extract.bind(a.extractor);
    a.extractor.extract = async (source) => {
      extraction.resolve();
      await resume.promise;
      return originalExtract(source);
    };
    const processing = a.process.execute(sourceA.id);
    await extraction.promise;
    try {
      // Projection must not hold the write queue while awaiting this ingestion's next write.
      await expect(a.sharing.sync(a.project.id, shared)).rejects.toThrow('Knowledge ingestion is active');
    } finally {
      resume.resolve();
      await processing;
      a.extractor.extract = originalExtract;
    }
    await a.sharing.sync(a.project.id, shared);
    await b.sharing.sync(b.project.id, shared);
    const [labB] = await b.labs.findByProjectId(b.project.id);
    expect(labB.name).toBe(labA.name);
    expect(labB.id).not.toBe(labA.id);
    expect(labB.sources).toHaveLength(1);
    expect(labB.sources[0].metadata).toEqual({ category: 'operations', nested: { provenance: 'release-doc' } });
    const refs = await a.sharing.getPortableLabRefs(a.project.id, [labA.id, privateLabA.id]);
    expect(refs).toHaveLength(1);
    expect(await b.sharing.resolvePortableLabRefs(b.project.id, refs)).toEqual([labB.id]);
    expect(await b.sharing.getPortableLabRefs(b.project.id, [labB.id])).toEqual(refs);
    await expect(b.sharing.resolvePortableLabRefs(b.project.id, [privateLabA.id])).rejects.toThrow('unavailable');
    const result = await b.retrieval.retrieveForLab({ projectId: b.project.id, labId: labB.id, query: 'Cobalt' });
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0].content).toContain('release branch');
    await b.labs.update(labB.id, { description: 'Edited from B' });
    await b.sharing.sync(b.project.id, shared);
    await a.sharing.sync(a.project.id, shared);
    expect((await a.labs.findById(labA.id)).description).toBe('Edited from B');
    // External edits use the same public document boundary as Git edits.
    const sourcePath = join(shared, 'knowledge', `source-${sourceA.id}.json`);
    const document = JSON.parse(await readFile(sourcePath, 'utf8'));
    document.content = 'Cobalt deploys from the verified branch.';
    await writeFile(sourcePath, JSON.stringify(document));
    await b.db.query(
      "CREATE TRIGGER reject_imported_index BEFORE INSERT ON knowledge_source_version_entity BEGIN SELECT RAISE(ABORT, 'index unavailable'); END",
    );
    await expect(b.sharing.sync(b.project.id, shared)).rejects.toThrow('failed local indexing');
    expect((await b.sources.findById(labB.sources[0].id)).content).toContain('release branch');
    expect((await b.retrieval.retrieveForLab({ projectId: b.project.id, labId: labB.id, query: 'Cobalt' })).citations[0].content).toContain('release branch');
    await b.db.query('DROP TRIGGER reject_imported_index');
    await b.sharing.sync(b.project.id, shared);
    const changed = await b.retrieval.retrieveForLab({ projectId: b.project.id, labId: labB.id, query: 'Cobalt' });
    expect(changed.citations[0].content).toContain('verified branch');
    expect(await b.db.getRepository(KnowledgeSourceVersionEntity).count()).toBe(2);
    await a.sharing.sync(a.project.id, shared);
    await b.remove.execute(labB.sources[0].id);
    await b.sharing.sync(b.project.id, shared);
    await a.sharing.sync(a.project.id, shared);
    expect((await a.sources.findById(sourceA.id)).status).toBe('disabled');
    expect((await a.retrieval.retrieveForLab({ projectId: a.project.id, labId: labA.id, query: 'Cobalt' })).citations).toHaveLength(0);
    const files = await readdir(join(shared, 'knowledge'));
    const bodies = (await Promise.all(files.map((path) => readFile(join(shared, 'knowledge', path), 'utf8')))).join('\n');
    expect(bodies).not.toContain('PRIVATE_CREDENTIAL');
    expect(bodies).not.toContain('PRIVATE_NESTED_ENV');
    expect(bodies).not.toContain('PRIVATE_AUTH');
    expect(bodies).not.toContain('Private derived history');
    await a.labs.update(labA.id, { description: 'Concurrent A' });
    await b.labs.update(labB.id, { description: 'Concurrent B' });
    await a.sharing.sync(a.project.id, shared);
    await expect(b.sharing.sync(b.project.id, shared)).rejects.toThrow('Knowledge sharing conflict');
    expect((await b.labs.findById(labB.id)).description).toBe('Concurrent B');
  } finally {
    await Promise.all([a.db.destroy(), b.db.destroy()]);
    if (oldDataDir === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = oldDataDir;
    if (oldEmbeddings === undefined) delete process.env.LILKA_EMBEDDING_BASE_URL;
    else process.env.LILKA_EMBEDDING_BASE_URL = oldEmbeddings;
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
