import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { AgentKnowledgeLabBindingEntity } from '@/server/lilka/knowledge-labs/domain/entities/agent-knowledge-lab-binding.entity';
import { KnowledgeIngestionJobEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-ingestion-job.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';
import { KnowledgeSourceVersionEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source-version.entity';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { EnsureProjectDefaultKnowledgeLabService } from '@/server/lilka/knowledge-labs/domain/services/ensure-project-default-knowledge-lab.service';
import { EntityExtractorService } from '@/server/lilka/knowledge-labs/domain/services/entity-extractor.service';
import { KnowledgeGraphService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-graph.service';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';
import { KnowledgeVectorStoreService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service';
import { AddKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/add-knowledge-source.use-case';
import { IngestProjectHistoryUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/ingest-project-history.use-case';
import { ProcessKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/process-knowledge-source.use-case';
import { QueryKnowledgeLabsUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/query-knowledge-labs.use-case';
import { RemoveKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/remove-knowledge-source.use-case';
import { KnowledgeChunkRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-chunk.repository.adapter';
import { KnowledgeLabRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-lab.repository.adapter';
import { KnowledgeSourceRepositoryAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-source.repository.adapter';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { SqliteVecExtensionService } from '@/server/shared/database/sqlite-vec.service';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('Built-in Project Index integration', () => {
  let db: DataSource;
  let workspaceDir: string;
  let project: ProjectEntity;
  let agent: AgentEntity;
  let queryLabs: QueryKnowledgeLabsUseCase;
  let bindingService: AgentKnowledgeLabBindingService;
  let ensureDefault: EnsureProjectDefaultKnowledgeLabService;
  let ingest: IngestProjectHistoryUseCase;
  let retrieval: KnowledgeRetrievalService;
  let sourceRepo: KnowledgeSourceRepositoryAdapter;

  beforeAll(async () => {
    workspaceDir = await mkdtemp(join(tmpdir(), 'lilka-project-index-'));
    await mkdir(join(workspaceDir, '.agents', 'agents', 'architect'), { recursive: true });
    await mkdir(join(workspaceDir, '.agents', 'knowledges'), { recursive: true });
    await writeFile(join(workspaceDir, '.agents', 'agents', 'architect', 'agent.md'), '# Architect\nAlways verify hexagonal boundaries.', 'utf8');
    await writeFile(join(workspaceDir, '.agents', '.env'), 'SECRET_TOKEN=must-never-be-indexed', 'utf8');
    await writeFile(join(workspaceDir, '.agents', 'private.key'), 'PRIVATE KEY must-never-be-indexed', 'utf8');
    await writeFile(join(workspaceDir, '.agents', 'knowledges', 'lab-manual.json'), '{"name":"manual-lab-skip"}', 'utf8');
    await writeFile(join(workspaceDir, 'AGENTS.md'), '# Root Rules\nPrefer simple modular designs.', 'utf8');

    db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true });
    await db.initialize();
    await db.query(
      'CREATE VIRTUAL TABLE knowledge_chunk_fts USING fts5(chunkId UNINDEXED, labId UNINDEXED, sourceId UNINDEXED, sourceVersionId UNINDEXED, content, heading)',
    );
    await db.query('CREATE TABLE native_memories (scope TEXT, path TEXT, id TEXT, revision INTEGER, deleted INTEGER, payload TEXT)');

    const logger = createPinoLoggerMock() as never;
    const labRepo = new KnowledgeLabRepositoryAdapter(db.getRepository(KnowledgeLabEntity), logger);
    sourceRepo = new KnowledgeSourceRepositoryAdapter(db.getRepository(KnowledgeSourceEntity), logger);
    const chunkRepo = new KnowledgeChunkRepositoryAdapter(db.getRepository(KnowledgeChunkEntityRef()), logger);
    queryLabs = new QueryKnowledgeLabsUseCase(logger, labRepo);
    bindingService = new AgentKnowledgeLabBindingService(db.getRepository(AgentKnowledgeLabBindingEntity), db.getRepository(KnowledgeLabEntity));
    ensureDefault = new EnsureProjectDefaultKnowledgeLabService(db);

    const embeddings = {
      embedMany: mock(async () => null),
      model: 'test-none',
      getEffectiveConfig: async () => ({ model: null, providerName: null }),
    } as never;
    const vec = new SqliteVecExtensionService(db, logger);
    const vectorStore = new KnowledgeVectorStoreService(db, vec, logger);
    const graph = new KnowledgeGraphService(db);
    retrieval = new KnowledgeRetrievalService(db, embeddings, vectorStore, graph);

    const addSource = new AddKnowledgeSourceUseCase(logger, sourceRepo, labRepo, db);
    const removeSource = new RemoveKnowledgeSourceUseCase(logger, sourceRepo, db);
    const processSource = new ProcessKnowledgeSourceUseCase(
      logger,
      sourceRepo,
      chunkRepo,
      new KnowledgeSourceExtractorService(db, { tools: async () => [] }),
      embeddings,
      new EntityExtractorService(),
      graph,
      vectorStore,
      db.getRepository(KnowledgeSourceVersionEntity),
      db.getRepository(KnowledgeIngestionJobEntity),
    );
    ingest = new IngestProjectHistoryUseCase(logger, db, ensureDefault, addSource, processSource, sourceRepo, removeSource, embeddings, vectorStore);

    project = await db.getRepository(ProjectEntity).save({
      name: 'Index Demo',
      localFolderPath: workspaceDir,
      injectMemoryContext: true,
    });
    agent = await db.getRepository(AgentEntity).save({
      name: 'Worker',
      description: 'Worker agent',
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: project.id,
      injectProjectMemory: true,
      injectKnowledgeContext: true,
    });

    const conv = await db.getRepository(ConversationEntity).save({ projectId: project.id, title: 'Auth Refactor Chat', kind: ConversationKind.AGENT });
    await db.getRepository(MessageEntity).save({ conversationId: conv.id, role: 'user', content: 'We switched session cookies to SameSite Lax.' });

    const task = await db.getRepository(TaskEntity).save({
      projectId: project.id,
      title: 'Fix OAuth redirect',
      input: 'Investigate callback mismatch',
      agentFinalReport: 'Aligned callback URL with loopback port.',
    });
    await db.getRepository(TaskCommentEntity).save({ taskId: task.id, authorType: 'user', body: 'Verified manually on Safari.' });

    await db.query('INSERT INTO native_memories VALUES (?, ?, ?, 1, 0, ?)', [
      `project:${project.id}`,
      'decisions/cache.md',
      'fact-1',
      JSON.stringify({ id: 'fact-1', path: 'decisions/cache.md', title: 'Cache TTL', body: 'Use 30 second TTL for local tags cache.' }),
    ]);
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    await rm(workspaceDir, { recursive: true, force: true });
  });

  test('excludes Project Index from user Knowledge Labs and rejects manual agent bindings', async () => {
    const defaultLabId = await ensureDefault.ensureForProject(project.id as never);
    expect(await queryLabs.execute(project.id as never)).toEqual([]);
    expect((await queryLabs.execute(project.id as never, { includeDefault: true })).map((l) => l.id)).toEqual([defaultLabId]);
    await expect(bindingService.validate(project.id as never, [defaultLabId], AgentScopeType.PROJECT)).rejects.toThrow(/Project Index/i);
  });

  test('indexes all origins while excluding secrets and manual knowledges/, cleans up deleted files, and auto-retrieves for project agents', async () => {
    const firstRun = await ingest.execute({ projectId: project.id as never });
    expect(firstRun.created).toBeGreaterThanOrEqual(5);

    const status = await ingest.getStatus(project.id as never);
    expect(status.byOrigin.dotagents.indexed).toBe(2); // agent.md + AGENTS.md (no .env, .key, knowledges/)
    expect(status.byOrigin.conversation.indexed).toBe(1);
    expect(status.byOrigin.task.indexed).toBe(1);
    expect(status.byOrigin.memory.indexed).toBe(1);

    const defaultLabId = await ensureDefault.findDefaultLabId(project.id as never);
    const sources = await sourceRepo.findByLabId(defaultLabId!);
    const names = sources.map((s) => s.name).join(' ');
    expect(names).not.toContain('.env');
    expect(names).not.toContain('private.key');
    expect(names).not.toContain('lab-manual.json');

    // Auto-retrieved for project agent WITHOUT manual Knowledge Lab binding!
    const fromAgent = await retrieval.retrieveForAgent({ agentId: agent.id, projectId: project.id as never, query: 'hexagonal boundaries SameSite' });
    expect(fromAgent.citations.length).toBeGreaterThan(0);

    const secretCheck = await retrieval.retrieveForAgent({ agentId: agent.id, projectId: project.id as never, query: 'must-never-be-indexed' });
    expect(secretCheck.citations).toEqual([]);

    // Paused Project Index stops automatic retrieval.
    await db.getRepository(KnowledgeLabEntity).update(defaultLabId!, { status: 'archived' });
    const paused = await retrieval.retrieveForAgent({ agentId: agent.id, projectId: project.id as never, query: 'hexagonal boundaries' });
    expect(paused.citations).toEqual([]);
    await db.getRepository(KnowledgeLabEntity).update(defaultLabId!, { status: 'active' });

    // Reprocess stale source even when content hash did not change.
    const anyReady = sources.find((s) => s.status === KnowledgeSourceStatus.READY)!;
    await db.getRepository(KnowledgeSourceEntity).update(anyReady.id, { status: KnowledgeSourceStatus.STALE });
    const reindex = await ingest.execute({ projectId: project.id as never, forceReprocessStale: true });
    expect(reindex.updated).toBe(1);

    // Deleting a .agents file disables its derived source on reindex.
    await rm(join(workspaceDir, '.agents', 'agents', 'architect', 'agent.md'));
    await ingest.execute({ projectId: project.id as never, origins: ['dotagents'] });
    const afterDelete = await sourceRepo.findByLabId(defaultLabId!);
    const removed = afterDelete.find((s) => s.name.includes('agent.md'));
    expect(removed?.status).toBe(KnowledgeSourceStatus.DISABLED);
  });
});

import { KnowledgeChunkEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-chunk.entity';

function KnowledgeChunkEntityRef() {
  return KnowledgeChunkEntity;
}
