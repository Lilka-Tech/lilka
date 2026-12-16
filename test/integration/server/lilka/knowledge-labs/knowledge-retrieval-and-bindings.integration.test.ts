import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { AgentKnowledgeLabBindingEntity } from '@/server/lilka/knowledge-labs/domain/entities/agent-knowledge-lab-binding.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeVectorStoreService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service';
import { KnowledgeLabRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-lab.repository.adapter';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SqliteVecExtensionService } from '@/server/shared/database/sqlite-vec.service';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('Knowledge agent lab bindings', () => {
  let db: DataSource;
  let create: CreateAgentUseCase;
  let update: UpdateAgentUseCase;
  let repository: AgentRepositoryAdapter;
  let projectA: ProjectEntity;
  let projectB: ProjectEntity;
  let labs: KnowledgeLabEntity[];

  beforeAll(async () => {
    db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true });
    await db.initialize();
    const logger = createPinoLoggerMock() as never;
    repository = new AgentRepositoryAdapter(
      db.getRepository(AgentEntity),
      db.getRepository(ToolCallPermissionEntity),
      db.getRepository(ModelEntity),
      db.getRepository(AcpProviderEntity),
      logger,
    );
    const bindings = new AgentKnowledgeLabBindingService(db.getRepository(AgentKnowledgeLabBindingEntity), db.getRepository(KnowledgeLabEntity));
    const capabilities = { assertSelectable: async () => undefined } as never;
    create = new CreateAgentUseCase(logger, repository, capabilities, undefined, bindings);
    update = new UpdateAgentUseCase(logger, repository, capabilities, bindings);
    projectA = await db.getRepository(ProjectEntity).save({ name: 'Bindings A' });
    projectB = await db.getRepository(ProjectEntity).save({ name: 'Bindings B' });
    labs = [];
    for (const [index, projectId] of [projectA.id, projectA.id, projectB.id].entries())
      labs.push(await db.getRepository(KnowledgeLabEntity).save({ projectId, name: `Lab ${index}`, status: 'active' }));
  }, 30_000);

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  async function assertBindings(agentId: AgentEntity['id'], expected: string[]) {
    const read = await repository.findAgentById(agentId);
    expect([...(read.knowledgeLabIds ?? [])].sort()).toEqual([...expected].sort());
    expect((await db.getRepository(AgentKnowledgeLabBindingEntity).findBy({ agentId })).map((row) => row.labId).sort()).toEqual([...expected].sort());
    const mirror = await db.query('SELECT knowledgeLabIds FROM agent_entity WHERE id=?', [agentId]);
    expect(JSON.parse(mirror[0].knowledgeLabIds).sort()).toEqual([...expected].sort());
  }

  test('create/update deduplicate, replace/remove, reject invalid bindings and clear ownership transitions atomically', async () => {
    const agent = await create.execute({
      name: 'Bound A',
      description: 'Binding fixture',
      systemPrompt: '',
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: projectA.id,
      knowledgeLabIds: [labs[0].id, labs[0].id, labs[1].id],
    });
    await assertBindings(agent.id, [labs[0].id, labs[1].id]);
    const count = await db.getRepository(AgentEntity).count();
    await expect(
      create.execute({
        name: 'Invalid global',
        description: 'Invalid binding fixture',
        systemPrompt: '',
        scopeType: AgentScopeType.GLOBAL,
        knowledgeLabIds: [labs[0].id],
      }),
    ).rejects.toThrow();
    expect(await db.getRepository(AgentEntity).count()).toBe(count);
    for (const invalid of [[labs[2].id], [crypto.randomUUID()]]) {
      await expect(update.execute(agent.id, { name: 'Must not persist', knowledgeLabIds: invalid as never })).rejects.toThrow();
      expect((await repository.findAgentById(agent.id)).name).toBe('Bound A');
      await assertBindings(agent.id, [labs[0].id, labs[1].id]);
    }
    await db.getRepository(KnowledgeLabEntity).update(labs[1].id, { status: 'archived' });
    await expect(update.execute(agent.id, { knowledgeLabIds: [labs[1].id] })).rejects.toThrow();
    await db.getRepository(KnowledgeLabEntity).update(labs[1].id, { status: 'active' });
    await update.execute(agent.id, { knowledgeLabIds: [labs[1].id] });
    await assertBindings(agent.id, [labs[1].id]);
    await update.execute(agent.id, { knowledgeLabIds: [] });
    await assertBindings(agent.id, []);
    await update.execute(agent.id, { knowledgeLabIds: [labs[0].id] });
    await update.execute(agent.id, { scopeProjectId: projectB.id });
    await assertBindings(agent.id, []);
    expect((await repository.findAgentById(agent.id)).scopeProjectId).toBe(projectB.id);
    await update.execute(agent.id, { scopeProjectId: projectA.id, knowledgeLabIds: [labs[0].id] });
    await assertBindings(agent.id, [labs[0].id]);
    await db.query("CREATE TRIGGER reject_binding BEFORE INSERT ON agent_knowledge_lab_binding_entity BEGIN SELECT RAISE(ABORT, 'binding unavailable'); END");
    await expect(update.execute(agent.id, { knowledgeLabIds: [labs[1].id] })).rejects.toThrow('binding unavailable');
    await assertBindings(agent.id, [labs[0].id]);
    await db.query('DROP TRIGGER reject_binding');
    await update.execute(agent.id, { scopeType: AgentScopeType.GLOBAL });
    await assertBindings(agent.id, []);
    expect((await repository.findAgentById(agent.id)).scopeProjectId).toBeNull();
  });
});

describe('Knowledge lab concurrency and deletion atomicity', () => {
  let db: DataSource;
  let repository: KnowledgeLabRepositoryAdapter;
  let projectId: ProjectEntity['id'];

  beforeAll(async () => {
    db = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [LILKA_SQLITE_ENTITIES],
      synchronize: true,
    });
    await db.initialize();
    projectId = (await db.getRepository(ProjectEntity).save({ name: 'Concurrency QA' })).id;
    repository = new KnowledgeLabRepositoryAdapter(db.getRepository(KnowledgeLabEntity), {} as never);
  }, 30_000);

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  test('serializes simultaneous create/rename, rejects duplicate names and retains independent Labs', async () => {
    const simultaneous = await Promise.allSettled([
      repository.create({ projectId, name: 'Repeated', tags: [] }),
      repository.create({ projectId, name: 'repeated', tags: [] }),
      repository.create({ projectId, name: 'Independent', tags: [] }),
    ]);
    expect(simultaneous.filter((value) => value.status === 'fulfilled')).toHaveLength(2);
    expect(simultaneous.filter((value) => value.status === 'rejected')).toHaveLength(1);
    let labs = await repository.findByProjectId(projectId);
    expect(labs).toHaveLength(2);
    const renamed = await Promise.allSettled(labs.map((lab) => repository.update(lab.id, { name: 'Same target' })));
    expect(renamed.filter((value) => value.status === 'fulfilled')).toHaveLength(1);
    expect(renamed.filter((value) => value.status === 'rejected')).toHaveLength(1);
    labs = await repository.findByProjectId(projectId);
    expect(labs).toHaveLength(2);
    expect(labs.filter((lab) => lab.name === 'Same target')).toHaveLength(1);
  });

  test('cancels pending jobs and removes FTS only for the deleted Lab in the same SQLite transaction', async () => {
    const deleted = await repository.create({
      projectId,
      name: 'Delete lifecycle',
      tags: [],
    });
    const retained = await repository.create({
      projectId,
      name: 'Keep lifecycle',
      tags: [],
    });
    await db.query('CREATE VIRTUAL TABLE knowledge_chunk_fts USING fts5(chunkId UNINDEXED, labId UNINDEXED, content)');
    await db.query('CREATE TABLE knowledge_audit_event (id TEXT, projectId TEXT, labId TEXT, action TEXT, actor TEXT, details TEXT, createdAt TEXT)');
    for (const lab of [deleted, retained]) {
      await db.query('INSERT INTO knowledge_chunk_fts (chunkId,labId,content) VALUES (?,?,?)', [lab.id, lab.id, 'Lifecycle indexed content']);
      await db.query(
        "INSERT INTO knowledge_ingestion_job_entity (id,projectId,labId,sourceId,idempotencyKey,status,stage,leaseOwner) VALUES (?,?,?,?,?,'running','extracting','owned-test')",
        [lab.id, projectId, lab.id, lab.id, lab.id],
      );
    }
    await repository.delete(deleted.id);
    expect(await db.query('SELECT * FROM knowledge_lab_entity WHERE id=?', [deleted.id])).toHaveLength(0);
    expect(await db.query('SELECT * FROM knowledge_chunk_fts WHERE labId=?', [deleted.id])).toHaveLength(0);
    expect(await db.query('SELECT status,leaseOwner FROM knowledge_ingestion_job_entity WHERE labId=?', [deleted.id])).toEqual([
      { status: 'cancelled', leaseOwner: null },
    ]);
    expect(await db.query('SELECT status FROM knowledge_ingestion_job_entity WHERE labId=?', [retained.id])).toEqual([{ status: 'running' }]);
    expect(await db.query('SELECT * FROM knowledge_chunk_fts WHERE labId=?', [retained.id])).toHaveLength(1);
  });

  test('rolls back Lab deletion when an existing search index cannot be updated', async () => {
    const lab = await repository.create({
      projectId,
      name: 'Delete must rollback',
      tags: [],
    });
    await db.query('DROP TABLE knowledge_chunk_fts');
    await db.query('CREATE TABLE knowledge_chunk_fts (labId TEXT)');
    await db.query('INSERT INTO knowledge_chunk_fts VALUES (?)', [lab.id]);
    await db.query("CREATE TRIGGER reject_fts_delete BEFORE DELETE ON knowledge_chunk_fts BEGIN SELECT RAISE(ABORT, 'FTS write blocked'); END");
    await expect(repository.delete(lab.id)).rejects.toThrow('FTS write blocked');
    expect((await repository.findById(lab.id)).id).toBe(lab.id);
    expect(await db.query('SELECT * FROM knowledge_chunk_fts WHERE labId=?', [lab.id])).toHaveLength(1);
  });
});

describe('Knowledge retrieval SQLite integration', () => {
  const dirs: string[] = [];
  const databases: DataSource[] = [];

  async function openDatabase(path?: string): Promise<{ db: DataSource; path: string }> {
    const directory = path ? null : await mkdtemp(join(tmpdir(), 'lilka-knowledge-retrieval-'));
    if (directory) dirs.push(directory);
    const databasePath = path ?? join(directory!, 'knowledge.sqlite');
    const db = new DataSource({ type: 'sqlite', database: databasePath, entities: [], synchronize: false });
    await db.initialize();
    databases.push(db);
    return { db, path: databasePath };
  }

  async function seed(db: DataSource): Promise<void> {
    await db.query('CREATE TABLE knowledge_lab_entity (id varchar PRIMARY KEY, projectId varchar NOT NULL, status varchar NOT NULL)');
    await db.query('CREATE TABLE agent_knowledge_lab_binding_entity (id varchar PRIMARY KEY, agentId varchar NOT NULL, labId varchar NOT NULL)');
    await db.query(
      'CREATE TABLE knowledge_source_entity (id varchar PRIMARY KEY, labId varchar NOT NULL, name varchar NOT NULL, status varchar NOT NULL, publishedVersionId varchar)',
    );
    await db.query('CREATE TABLE knowledge_source_version_entity (id varchar PRIMARY KEY, sourceId varchar NOT NULL, status varchar NOT NULL)');
    await db.query(
      'CREATE TABLE knowledge_chunk_entity (id varchar PRIMARY KEY, sourceId varchar NOT NULL, labId varchar NOT NULL, sourceVersionId varchar, content text, metadata text)',
    );
    await db.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, injectKnowledgeContext boolean NOT NULL DEFAULT 0)');
    await db.query("INSERT INTO agent_entity VALUES ('agent-a', 1), ('agent-b', 1)");
    await db.query(
      'CREATE VIRTUAL TABLE knowledge_chunk_fts USING fts5(chunkId UNINDEXED, labId UNINDEXED, sourceId UNINDEXED, sourceVersionId UNINDEXED, content, heading)',
    );
    await db.query(
      "INSERT INTO knowledge_lab_entity VALUES ('lab-bound', 'project-a', 'active'), ('lab-unbound', 'project-a', 'active'), ('lab-other', 'project-b', 'active')",
    );
    await db.query("INSERT INTO agent_knowledge_lab_binding_entity VALUES ('binding-a', 'agent-a', 'lab-bound'), ('binding-b', 'agent-b', 'lab-unbound')");
    await db.query(`INSERT INTO knowledge_source_entity VALUES
      ('source-hit', 'lab-bound', 'Manual', 'ready', 'version-hit'),
      ('source-old', 'lab-bound', 'Old manual', 'ready', 'version-new'),
      ('source-pending', 'lab-bound', 'Pending', 'pending', 'version-pending'),
      ('source-unbound', 'lab-unbound', 'Unbound', 'ready', 'version-unbound'),
      ('source-other', 'lab-other', 'Other project', 'ready', 'version-other')`);
    await db.query(`INSERT INTO knowledge_source_version_entity VALUES
      ('version-hit', 'source-hit', 'ready'), ('version-old', 'source-old', 'ready'), ('version-new', 'source-old', 'ready'),
      ('version-pending', 'source-pending', 'ready'), ('version-unbound', 'source-unbound', 'ready'), ('version-other', 'source-other', 'ready')`);
    const rows = [
      ['chunk-hit', 'source-hit', 'lab-bound', 'version-hit', 'A ação usa o marcador orquídea.', '{"page":2}'],
      ['chunk-old', 'source-old', 'lab-bound', 'version-old', 'orquídea de versão antiga', '{}'],
      ['chunk-pending', 'source-pending', 'lab-bound', 'version-pending', 'orquídea ainda pendente', '{}'],
      ['chunk-unbound', 'source-unbound', 'lab-unbound', 'version-unbound', 'orquídea não associada', '{}'],
      ['chunk-other', 'source-other', 'lab-other', 'version-other', 'orquídea de outro projeto', '{}'],
    ];
    for (const row of rows) {
      await db.query('INSERT INTO knowledge_chunk_entity VALUES (?, ?, ?, ?, ?, ?)', row);
      await db.query('INSERT INTO knowledge_chunk_fts VALUES (?, ?, ?, ?, ?, ?)', [row[0], row[2], row[1], row[3], row[4], 'heading']);
    }
  }

  afterEach(async () => {
    for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
    await Promise.all(dirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  test('retrieves only ready published chunks from the bound project and survives reopen', async () => {
    const opened = await openDatabase();
    await seed(opened.db);
    expect(
      (await opened.db.query(`SELECT chunkId FROM knowledge_chunk_fts WHERE knowledge_chunk_fts MATCH '"orquídea"'`)).map((row: any) => row.chunkId),
    ).toEqual(['chunk-hit', 'chunk-old', 'chunk-pending', 'chunk-unbound', 'chunk-other']);
    const embeddings = { embedMany: mock(async () => null), model: 'test-local' } as never;
    const vec1 = new SqliteVecExtensionService(opened.db, { info() {}, warn() {}, error() {} } as never);
    await vec1.ensureLoaded();
    const store1 = new KnowledgeVectorStoreService(opened.db, vec1, { info() {}, warn() {}, error() {} } as never);
    let retrieval = new KnowledgeRetrievalService(opened.db, embeddings, store1);

    const first = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'ação, orquídea!' });
    expect(first.lexicalMode).toBe('fts5');
    expect(first.citations.map((item) => item.chunkId)).toEqual(['chunk-hit']);
    expect(first.citations[0]?.location).toEqual({ page: 2 });
    const adapter = new KnowledgeContextAdapter();
    const context = await adapter.buildContext();
    expect(context).toBe('');
    expect(first.citations[0]?.sourceVersionId).toBe('version-hit');
    expect(await adapter.buildContext({ agentId: 'agent-a' as never, projectId: 'project-b' as never, query: 'orquídea' })).toBe('');
    const secondAgent = await retrieval.retrieveForAgent({ agentId: 'agent-b' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(secondAgent.citations.map((item) => item.chunkId)).toEqual(['chunk-unbound']);
    const wrongProject = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-b' as never, query: 'orquídea' });
    expect(wrongProject.citations).toEqual([]);

    await opened.db.destroy();
    const reopened = await openDatabase(opened.path);
    const vec2 = new SqliteVecExtensionService(reopened.db, { info() {}, warn() {}, error() {} } as never);
    await vec2.ensureLoaded();
    const store2 = new KnowledgeVectorStoreService(reopened.db, vec2, { info() {}, warn() {}, error() {} } as never);
    retrieval = new KnowledgeRetrievalService(reopened.db, embeddings, store2);
    const afterRestart = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(afterRestart.citations.map((item) => item.chunkId)).toEqual(['chunk-hit']);
    await reopened.db.destroy();
  });

  test('uses LIKE after an induced FTS failure and returns nothing for an absent marker', async () => {
    const opened = await openDatabase();
    await seed(opened.db);
    await opened.db.query('DROP TABLE knowledge_chunk_fts');
    const vec = new SqliteVecExtensionService(opened.db, { info() {}, warn() {}, error() {} } as never);
    await vec.ensureLoaded();
    const store = new KnowledgeVectorStoreService(opened.db, vec, { info() {}, warn() {}, error() {} } as never);
    const retrieval = new KnowledgeRetrievalService(opened.db, { embedMany: mock(async () => null), model: 'test-local' } as never, store);

    const fallback = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orquídea' });
    expect(fallback.lexicalMode).toBe('like');
    expect(fallback.citations.map((item) => item.chunkId)).toEqual(['chunk-hit']);
    const wildcard = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'orqu_dea' });
    expect(wildcard.citations).toEqual([]);
    const absent = await retrieval.retrieveForAgent({ agentId: 'agent-a' as never, projectId: 'project-a' as never, query: 'marcador-inexistente' });
    expect(absent.citations).toEqual([]);
    expect(retrieval.formatContext(absent)).toBe('');
    await opened.db.destroy();
  });
});
