import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createOpenAI } from '@ai-sdk/openai';
import { jsonSchema } from 'ai';
import { DataSource, EntitySchema } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions';
import { ReactionActionHandlerRegistry } from '@/server/lilka/hooks/application/reactions/reaction-action-handler.registry';
import { TypeOrmReactionExecutor } from '@/server/lilka/hooks/application/reactions/typeorm-reaction.executor';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime/hook-runtime-coordinator';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain/entities/hook-reaction-dispatch.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';
import { LEARNING_SIGNAL_EXECUTOR } from '@/server/lilka/improvements/domain/contracts/learning-signal-executor.port';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryLilkaSourceService } from '@/server/lilka/memories/domain/services/history-lilka-source.service';
import { HistoryPrivateStorageService } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { MemoryCandidateService } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { MemoryDomainService } from '@/server/lilka/memories/domain/services/memory-domain.service';
import { MemoryEngineMigrationService } from '@/server/lilka/memories/domain/services/memory-engine-migration.service';
import { MemoryEnginePipelineService } from '@/server/lilka/memories/domain/services/memory-engine-pipeline.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { A2uiResponseStreamService } from '@/server/lilka/messages/domain/services/a2ui-response-stream.service';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { MemoryContextAdapter } from '@/server/lilka/messages/outbound/adapters/memory-context.adapter';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { createLilkaDbHarness, type LilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv, type TempWorkspace } from '../../../../harnesses/temp-workspace';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const noopLogger = { info() {}, warn() {}, error() {}, debug() {} };

describe('Hook turn assistant run identity', () => {
  it('persists assistant generation run identity with and without a model-call journal', async () => {
    const mapping = new EntitySchema({
      name: 'MessageEntity',
      target: MessageEntity,
      columns: {
        id: { type: String, primary: true, generated: 'uuid' },
        role: { type: String },
        actorUserId: { type: String, nullable: true },
        generationRunId: { type: String, nullable: true },
        modelCallId: { type: String, nullable: true },
        content: { type: 'simple-json' },
        conversationId: { type: String },
        createdAt: { type: Date },
        persistedAt: { type: Date, nullable: true },
      },
    });
    const dbHarness = await createLilkaDbHarness({ entities: [mapping] });
    try {
      const repository = dbHarness.dataSource.getRepository(MessageEntity);
      const adapter = new MessagesRepositoryAdapter(repository, { info() {} } as never);
      const conversationId = randomUUID() as never;
      const actorUserId = randomUUID() as never;
      const result = { text: 'A grounded answer', streamParts: [], finishReason: 'stop' } as never;
      const withoutJournal = randomUUID();
      const first = await adapter.createAssistantConversationMessage(conversationId, result, actorUserId, withoutJournal);
      expect((await repository.findOneByOrFail({ id: first.id })).generationRunId).toBe(withoutJournal);
      const withJournal = randomUUID();
      const second = await adapter.createAssistantConversationMessage(conversationId, result, actorUserId, withJournal);
      await adapter.updateMessage(second.id, { generationRunId: withJournal, modelCallId: randomUUID() } as never);
      const persisted = await repository.findOneByOrFail({ id: second.id });
      expect(persisted.generationRunId).toBe(withJournal);
      expect(persisted.modelCallId).toBeDefined();
      expect((await repository.find()).map((message) => message.generationRunId).sort()).toEqual([withoutJournal, withJournal].sort());
    } finally {
      await dbHarness.close();
    }
  });
});

describe('post-turn memory source admission', () => {
  it('persists only a completed generation run, keeps explicit User and Project scopes, and is idempotent', async () => {
    const dbHarness = await createLilkaDbHarness({
      entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity],
    });
    const db = dbHarness.dataSource;
    try {
      const principalId = randomUUID();
      const projectId = randomUUID();
      const runId = randomUUID();
      const otherRunId = randomUUID();
      const conversationId = randomUUID();
      const settings = db.getRepository(HistorySettingEntity);
      const userSetting = await settings.save({
        principalId,
        deviceId: randomUUID(),
        scopeType: 'user',
        scopeId: principalId,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(0),
        chroniclesEnabled: false,
      });
      const projectSetting = await settings.save({
        principalId,
        deviceId: randomUUID(),
        scopeType: 'project',
        scopeId: projectId,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(0),
        chroniclesEnabled: false,
      });
      const messages = [
        {
          id: randomUUID(),
          generationRunId: runId,
          actorUserId: principalId,
          role: 'user',
          content: 'remember Ada likes tea',
          conversationId,
          conversation: { projectId },
          createdAt: new Date(),
          contextExcluded: false,
          taskId: null,
        },
        {
          id: randomUUID(),
          generationRunId: runId,
          actorUserId: principalId,
          role: 'assistant',
          content: 'I will remember that.',
          conversationId,
          conversation: { projectId },
          createdAt: new Date(),
          contextExcluded: false,
          taskId: null,
        },
        {
          id: randomUUID(),
          generationRunId: otherRunId,
          actorUserId: principalId,
          role: 'user',
          content: 'unrelated',
          conversationId: randomUUID(),
          conversation: { projectId },
          createdAt: new Date(),
          contextExcluded: false,
          taskId: null,
        },
      ];
      const query = () => {
        let run = '';
        let principal = '';
        let project: string | undefined;
        const builder = {
          leftJoinAndSelect: () => builder,
          where: (_sql: string, params: { generationRunId: string; principal?: string; principalId?: string }) => {
            run = params.generationRunId;
            principal = params.principal ?? params.principalId ?? '';
            return builder;
          },
          andWhere: (_sql: string, params: { projectId?: string }) => {
            project = params.projectId;
            return builder;
          },
          orderBy: () => builder,
          addOrderBy: () => builder,
          getMany: async () =>
            messages.filter(
              (message) => message.generationRunId === run && message.actorUserId === principal && (!project || message.conversation.projectId === project),
            ),
          getOne: async () =>
            messages.find((message) => message.generationRunId === run && message.actorUserId === principal && message.role === 'user') ?? null,
        };
        return builder;
      };
      const facade = { getRepository: (entity: unknown) => (entity === MessageEntity ? { createQueryBuilder: query } : db.getRepository(entity as never)) };
      const history = {
        principal: async () => principalId,
        assertProject: async (id: string) => {
          if (id !== projectId) throw new Error('project not owned');
        },
        setting: async (scope?: string) => settings.findOneByOrFail({ id: scope ? projectSetting.id : userSetting.id }),
      };
      const stored = new Map<string, unknown>();
      const files = {
        write: async (_principal: string, path: string, content: unknown) => {
          stored.set(path, content);
        },
        remove: async (_principal: string, path: string) => {
          stored.delete(path);
        },
      };
      const collector = new HistoryLilkaSourceService(facade as never, history as never, files as never);
      const first = await collector.collectGenerationRun(runId, projectId);
      expect(first).toHaveLength(2);
      expect(first.every((source) => source.projectId === projectId && source.principalId === principalId)).toBe(true);
      expect(stored.get(first[0]!.textPath)).toMatchObject({ content: 'remember Ada likes tea' });
      expect(await collector.collectGenerationRun(runId, projectId)).toEqual(first);
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(2);
      expect((await collector.collectGenerationRun(runId)).map((source) => source.id).sort()).not.toEqual(first.map((source) => source.id).sort());
      expect(await db.getRepository(HistorySourceEntity).count()).toBe(4);
      const unavailableRuntime = { get: () => ({ resolveInstalled: () => null }) };
      const curation = new HistoryCurationService(
        db,
        { ...history, expire: async () => 0 } as never,
        new CurationBatchService(db),
        unavailableRuntime as never,
        collector,
      );
      await expect(curation.runGenerationMemory(runId, 'project')).rejects.toThrow('CURATION_DEPENDENCIES_UNAVAILABLE');
      const batches = await db.getRepository(CurationBatchEntity).find();
      expect(batches).toHaveLength(1);
      expect(batches[0]!.purpose).toBe('memory');
      expect(batches[0]!.authority.target).toEqual({ type: 'project', id: projectId });
      expect(batches[0]!.sources.map((source) => source.id).sort()).toEqual(first.map((source) => source.id).sort());
      await expect(collector.collectGenerationRun(otherRunId, projectId)).rejects.toThrow('HOOK_MEMORY_COMPLETED_TURN_REQUIRED');
    } finally {
      await dbHarness.close();
    }
  });
});

describe('Hook turn memory real provider durability', () => {
  it('persists completed conversation turn memory through the durable Hook reaction and reloads isolated User/Project native SQLite records', async () => {
    const workspace = createTempWorkspace('hook-memory-provider-');
    const restoreEnv = overrideProcessEnv({ LILKA_DATA_DIR: workspace.path('personal') });
    let db = await new DataSource({
      type: 'sqlite',
      database: workspace.path('fixture.sqlite'),
      synchronize: true,
      entities: [LILKA_SQLITE_ENTITIES],
    }).initialize();
    const makeGateway = () => {
      const store = new NativeMemoryStoreService(db);
      const projection = new NativeMemoryProjectionService(store);
      return new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), new NativeMemoryMigrationService(store, projection));
    };
    const gateway = makeGateway();
    const tasks = new Map<string, Record<string, unknown>>();
    const taskDb = new Proxy(db, {
      get(target, key) {
        if (key === 'getRepository') {
          return (entity: unknown) =>
            entity === TaskEntity ? { findOneBy: async ({ id }: { id: string }) => tasks.get(id) ?? null } : target.getRepository(entity as never);
        }
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    try {
      const principalId = randomUUID();
      const projectId = randomUUID();
      const project = { id: projectId, localFolderPath: workspace.root, harnessSharingEnabled: true };
      await db.getRepository(UserSettingsEntity).save({ id: principalId });
      const settings = db.getRepository(HistorySettingEntity);
      const runs = new Map<string, { scopeType: MemoryStoreScopeType; marker: string }>();
      const markers = new Map<MemoryStoreScopeType, string>();
      for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
        const targetId = scopeType === MemoryStoreScopeType.USER ? principalId : projectId;
        const marker = `Hook memory ${scopeType} ${randomUUID()}`;
        const runId = randomUUID();
        markers.set(scopeType, marker);
        await settings.save({
          principalId,
          deviceId: randomUUID(),
          scopeType,
          scopeId: targetId,
          policy: HistoryPolicySchema.parse({}),
          rules: [],
          version: 1,
          enabledAfter: new Date(0),
          chroniclesEnabled: false,
        });
        const conversation = await db.getRepository(ConversationEntity).save({
          title: `Memory ${scopeType}`,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId,
        });
        await db.getRepository(MessageEntity).save([
          { role: 'user', content: marker, actorUserId: principalId, conversationId: conversation.id, generationRunId: runId, lifecycleStatus: 'completed' },
          {
            role: 'assistant',
            content: `Acknowledged ${marker}`,
            actorUserId: principalId,
            conversationId: conversation.id,
            generationRunId: runId,
            lifecycleStatus: 'completed',
          },
        ]);
        runs.set(runId, { scopeType, marker });
      }
      const history = {
        principal: async () => principalId,
        assertProject: async (id: string) => {
          if (id !== projectId) throw new Error('project not owned');
          return project;
        },
        setting: async (id?: string) => settings.findOneByOrFail({ scopeType: id ? 'project' : 'user', scopeId: id ?? principalId }),
        expire: async () => 0,
      };
      const files = new HistoryPrivateStorageService();
      const sources = new HistoryLilkaSourceService(db, history as never, files as never);
      const engines = new MemoryEngineStoreService(db);
      const domains = new MemoryDomainService(db);
      let candidates: MemoryCandidateService;
      let pipeline: MemoryEnginePipelineService;
      let curation: HistoryCurationService;
      const modules = {
        get: (token: unknown) => {
          if (token === MemoryEngineStoreService) return engines;
          if (token === LEARNING_SIGNAL_EXECUTOR) return { drain: async () => ({ processed: 0 }) };
          if (token === MemoryEngineMigrationService) return { preview: async () => ({ pending: false }) };
          if (token === MemoryCandidateService) return candidates;
          if (token === MemoryEnginePipelineService) return pipeline;
          if (token === HistoryCurationService) return curation;
          if (token === CreateTaskUseCase) {
            return {
              execute: async (created: Record<string, unknown>) => {
                expect(created.agencyId).toBe('00000000-0000-4000-8000-000000000101');
                const task = { ...created, id: randomUUID(), status: 'pending' };
                tasks.set(task.id, task);
                return { task };
              },
            };
          }
          if (token === ExecuteTaskUseCase) {
            return {
              execute: async (id: string) => {
                const task = tasks.get(id)!;
                const triggerExecution = task.triggerExecution as {
                  curation: { target: { type: MemoryStoreScopeType; id: string }; batchId: string };
                };
                const target = triggerExecution.curation.target;
                const batch = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: triggerExecution.curation.batchId });
                const evidence = await Promise.all(
                  batch.sources.map(async (reference) => {
                    const source = await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: reference.id });
                    return files.read<{ role: string; content: string }>(principalId, source.textPath);
                  }),
                );
                expect(evidence.map((item) => item.role).sort()).toEqual(['assistant', 'user']);
                const marker = evidence.find((item) => item.role === 'user')!.content;
                task.status = 'running';
                await candidates.publish(id, [
                  {
                    kind: target.type === 'user' ? 'preference' : 'context',
                    knowledgeScope: target.type === 'user' ? 'personal' : 'project',
                    title: 'Hook turn',
                    reason: 'Durable source declaration',
                    claims: [{ text: marker, sourceIds: batch.sources.map((source) => source.id), basis: 'user-declaration' }],
                    operation: { type: 'create', path: 'facts/hook-turn.md', body: marker },
                  },
                ]);
                task.status = 'completed';
              },
            };
          }
          throw new Error(`Unexpected dependency ${String(token)}`);
        },
      };
      curation = new HistoryCurationService(taskDb as never, history as never, new CurationBatchService(db), modules as never, sources as never);
      const agencyId = '00000000-0000-4000-8000-000000000101';
      const stepId = randomUUID();
      curation.validateAgency = async () =>
        [
          {
            stepId,
            agencyId,
            stage: 'operational',
            stepName: 'Synthetic writer',
            allowedNextStepIds: [],
            entryStepId: stepId,
            finalStepId: randomUUID(),
            failStepId: randomUUID(),
            agentId: randomUUID(),
            modelId: randomUUID(),
            systemPrompt: 'Synthetic extractor',
            modelSnapshot: { providerId: randomUUID(), name: 'Synthetic model', supportsTools: true, supportsStreaming: true, interactionKind: 'generative' },
          },
        ] as never;
      const curationAccess = {
        authorize: async (taskId: string) => {
          const task = tasks.get(taskId) as { triggerExecution: { curation: { batchId: string } } };
          const batch = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: task.triggerExecution.curation.batchId });
          return { authority: task.triggerExecution.curation, batch };
        },
      };
      candidates = new MemoryCandidateService(db, curationAccess as never, domains, engines);
      pipeline = new MemoryEnginePipelineService(taskDb, candidates, engines, domains, new NativeMemoryStoreService(db), gateway, {} as never);
      try {
        const reactionRepository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
        const reactionExecutor = new TypeOrmReactionExecutor(db.getRepository(HookActionEntity), new ReactionActionHandlerRegistry(), curation);
        const published: string[] = [];
        const dispatcher = new HookReactionDispatcher(
          reactionRepository,
          {
            publish: async (id) => {
              published.push(id);
            },
          },
          reactionExecutor,
        );
        const actionExecutor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
          reactions: dispatcher,
          moduleRef: modules,
          dataSource: new Proxy(db, {
            get(target, key) {
              if (key === 'getRepository') {
                return (entity: unknown) => (entity === ProjectEntity ? { findOneBy: async () => project } : target.getRepository(entity as never));
              }
              const value = Reflect.get(target, key);
              return typeof value === 'function' ? value.bind(target) : value;
            },
          }),
        }) as HookLifecycleActionExecutor;
        const sink = new ScopedLifecycleSink(
          db,
          async () => principalId,
          (action, event, scope, state) => actionExecutor.execute(action, event, scope, state),
        );
        for (const [runId, run] of runs) {
          const actionId = randomUUID();
          const config = {
            id: actionId,
            kind: 'transform' as const,
            enabled: true,
            order: 0,
            condition: null,
            transform: { type: 'transform' as const, id: 'memory-extraction' },
            config: { scope: run.scopeType },
          };
          const definition = await new HookConfigurationRepository(db).createDefinition(
            { ownerType: 'user', ownerId: principalId, event: 'agent_message_after', resolution: 'compose', enabled: true, order: 0, revision: 1 },
            [{ id: actionId, kind: 'transform', enabled: true, order: 0, condition: null, config, failurePolicy: { kind: 'stop' }, revision: 1 }],
          );
          const agentId = randomUUID();
          await sink.emit({
            boundary: 'run',
            phase: 'before',
            operationId: runId,
            runId,
            planRevision: 0,
            userId: principalId,
            projectId,
            agentId,
            trigger: 'conversation',
          });
          await sink.emit({
            boundary: 'turn',
            phase: 'after',
            operationId: runId,
            runId,
            planRevision: 0,
            userId: principalId,
            projectId,
            agentId,
            trigger: 'conversation',
          });
          await db.getRepository(HookDefinitionEntity).update(definition.id, { enabled: false });
        }
        expect(published).toHaveLength(2);
        for (const id of published) expect(await dispatcher.work(id)).toBe(true);
        expect((await db.getRepository(HookReactionDispatchEntity).find()).map((reaction) => [reaction.status, reaction.failureCode])).toEqual([
          ['completed', null],
          ['completed', null],
        ]);
        expect(await db.getRepository(HistorySourceEntity).count()).toBe(4);
        for (const source of await db.getRepository(HistorySourceEntity).find()) {
          expect((await files.read<{ content: string }>(principalId, source.textPath)).content).toContain('Hook memory');
        }
        const [userRunId, projectRunId] = [...runs.keys()];
        expect(await curation.runGenerationMemory(userRunId!, 'user')).toEqual({ processed: 0 });
        expect(await curation.runGenerationMemory(projectRunId!, 'project')).toEqual({ processed: 0 });
        expect(tasks.size).toBe(2);
        expect((await db.getRepository(CurationBatchEntity).find()).map((batch) => batch.state)).toEqual(['completed', 'completed']);
        expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(2);
        // Close the SQLite handle, then reopen its on-disk image. Reconstructing
        // services on one live handle would not prove restart durability.
        await curation.onModuleDestroy();
        await db.destroy();
        db = await new DataSource({
          type: 'sqlite',
          database: workspace.path('fixture.sqlite'),
          synchronize: false,
          entities: [LILKA_SQLITE_ENTITIES],
        }).initialize();
        const reloadedGateway = makeGateway();
        const reloadedStore = new NativeMemoryStoreService(db);
        const reloadedProjection = new NativeMemoryProjectionService(reloadedStore);
        const readback: string[] = [];
        for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
          const target = { type: scopeType, id: scopeType === MemoryStoreScopeType.USER ? principalId : projectId };
          const result = await reloadedGateway.callTool({
            backend: MemoryBackendKind.OPERATIONAL,
            scope: target,
            project: scopeType === MemoryStoreScopeType.PROJECT ? project : undefined,
            access: ['read'],
            name: 'memory_read_page',
            args: { path: 'facts/hook-turn.md' },
          });
          expect(JSON.stringify(result)).toContain(markers.get(scopeType)!);
          const input = { backend: MemoryBackendKind.OPERATIONAL, scope: target, project: scopeType === MemoryStoreScopeType.PROJECT ? project : undefined };
          const projection = await reloadedProjection.reconcile(input);
          expect(projection.errors).toEqual([]);
          expect(projection.pending).toBe(0);
          expect(await readFile(join(projection.root!, 'facts/hook-turn.md'), 'utf8')).toContain(markers.get(scopeType)!);
          const foreignId = randomUUID();
          const foreign = {
            ...input,
            scope: { ...target, id: foreignId },
            project: scopeType === MemoryStoreScopeType.PROJECT ? { ...project, id: foreignId } : undefined,
          };
          expect(await reloadedStore.read(foreign, 'facts/hook-turn.md')).toBeNull();
          // Production ACP HTTP bridge and native memory gateway, with identity
          // supplied by the server closure, not the caller's arguments.
          const definition = {
            name: 'memory_read_page',
            group: 'memory',
            description: 'Read fixture memory',
            parametersSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
          };
          const bridge = new AcpWorkspaceBridge(
            ['memory_read_page'],
            {
              getSchema: () => definition,
              execute: async (_name: string, args: Record<string, unknown>) =>
                reloadedGateway.callTool({ ...input, access: ['read'], name: 'memory_read_page', args: { path: args.path } }),
            } as never,
            { get: () => definition } as never,
            {},
          );
          try {
            const config = await bridge.open();
            const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));
            const call = (arguments_: Record<string, unknown>) =>
              fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'content-type': 'application/json' },
                body: JSON.stringify({ name: 'memory_read_page', arguments: arguments_ }),
              });
            const response = await call({ path: 'facts/hook-turn.md' });
            expect(response.status).toBe(200);
            expect(JSON.stringify(await response.json())).toContain(markers.get(scopeType)!);
            expect((await call({ path: 'facts/hook-turn.md', __activeMemoryPrincipal: foreignId })).status).toBe(400);
          } finally {
            await bridge.close();
          }
          readback.push(JSON.stringify(result));
        }
        expect(readback[0]).not.toEqual(readback[1]);
      } finally {
        await curation.onModuleDestroy();
      }
    } finally {
      restoreEnv();
      await db.destroy();
      workspace.cleanup();
    }
  });
});

describe('deterministic main chat context without a configured System 1', () => {
  let dbHarness: LilkaDbHarness;
  let workspace: TempWorkspace;

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
    workspace = createTempWorkspace('lilka-deterministic-chat-');
  });

  afterAll(async () => {
    await dbHarness.close();
    workspace.cleanup();
  });

  it('runs persisted default hooks and recovers AGENTS, chronicles and knowledge with no engine or credential call', async () => {
    const db = dbHarness.dataSource;
    const project = randomUUID();
    const agent = randomUUID();
    const conversation = randomUUID();
    const user = randomUUID();
    workspace.writeFile('.agents/agents.md', 'Follow principal chat fixture instructions.');
    await db.getRepository(ProjectEntity).save({ id: project, name: 'Principal', ownerId: user, localFolderPath: workspace.root, systemOneSettings: null });
    await db.getRepository(AgentEntity).save({ id: agent, name: 'lilkagent', scopeProjectId: project, injectKnowledgeContext: true });
    await db
      .getRepository(ConversationEntity)
      .save({ id: conversation, title: 'Principal', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: project });
    await db.getRepository(HistorySettingEntity).save({
      principalId: user,
      scopeType: 'project',
      scopeId: project,
      deviceId: 'fixture',
      chroniclesEnabled: true,
      policy: {} as never,
      rules: [],
      enabledAfter: new Date(0),
    });
    await db.getRepository(ChronicleEntity).save({
      scopeType: MemoryStoreScopeType.PROJECT,
      scopeId: project,
      localDate: '2026-10-17',
      revision: 1,
      summary: 'Earlier verified project decision.',
      sources: [],
      batchId: 'fixture',
      taskId: 'fixture',
      agencyVersion: 'fixture',
      promptVersion: 'fixture',
    });
    const defaults = new ProjectHookDefaultsService(db);
    await defaults.ensureForLilkagent(agent, project);
    const content = new HookContentStore();
    const knowledge = { buildContext: mock(async () => 'Retrieved project knowledge fixture.') };
    const actionExecutor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      dataSource: db,
      moduleRef: { get: () => ({ getOrCreateDefault: async () => ({ id: user }) }) },
      content,
      knowledge,
      portableRoots: new PortableRootResolver(),
      portableFiles: new PortableFilesystem(),
    }) as HookLifecycleActionExecutor;
    const engine = {
      enrichMetadata: mock(async () => {
        throw new Error('SYSTEM_ONE_MUST_NOT_BE_CALLED');
      }),
      toolErrors: mock(() => 0),
      clear: mock(() => {}),
    };
    const sink = new ScopedLifecycleSink(
      db,
      async () => user,
      (action, event, owners, state) => actionExecutor.execute(action, event, owners, state),
      undefined,
      undefined,
      undefined,
      engine as never,
      undefined,
    );
    const result = await new ScopedConversationContextPlanExecutor(sink, content).execute({
      projectId: project,
      agentId: agent,
      conversationId: conversation,
      cwd: workspace.root,
      prompt: 'Recover the project context.',
    });
    expect(result.instructions).toContain('Follow principal chat fixture instructions.');
    expect(result.turnContext).toContain('Earlier verified project decision.');
    expect(result.turnContext).toContain('Retrieved project knowledge fixture.');
    expect(knowledge.buildContext).toHaveBeenCalledWith({ agentId: agent, projectId: project, query: 'Recover the project context.' });
    expect(engine.enrichMetadata).not.toHaveBeenCalled();
    expect((await db.getRepository(ConversationEntity).findOneByOrFail({ id: conversation })).sessionContext).toContain(
      'Follow principal chat fixture instructions.',
    );
  });
});

describe('Hook memory observability and degradation diagnostics', () => {
  const warning = { scopeType: 'project', scopeId: 'p', reason: 'One document exceeds the retrieval budget; use memory_read.' };
  const event = { boundary: 'context', phase: 'before', operationKind: 'assembly', operationId: 'fixture', planRevision: 0 } as const;
  const action = (source: string) => ({
    id: 'retrieval',
    applicable: true,
    expression: 'always',
    failurePolicy: { kind: 'stop' },
    config: { id: randomUUID(), kind: 'retrieval', enabled: true, order: 0, source: { type: 'retrieval', id: source }, queryTemplate: '{{prompt}}', limit: 5 },
  });

  it('uses only the captured active principal Chronicle setting and refuses account changes during reads', async () => {
    const dbHarness = await createLilkaDbHarness();
    const db = dbHarness.dataSource;
    try {
      const principal = randomUUID();
      const other = randomUUID();
      const project = randomUUID();
      await db.getRepository(ProjectEntity).save({ id: project, name: 'Chronicle fixture', ownerId: principal });
      const settings = db.getRepository(HistorySettingEntity);
      const base = { scopeType: 'project' as const, scopeId: project, deviceId: randomUUID(), policy: {} as never, rules: [], enabledAfter: new Date(0) };
      await settings.save({ ...base, principalId: other, chroniclesEnabled: true });
      const own = await settings.save({ ...base, principalId: principal, chroniclesEnabled: false });
      await db.getRepository(ChronicleEntity).save({
        scopeType: MemoryStoreScopeType.PROJECT,
        scopeId: project,
        localDate: '2026-10-17',
        revision: 1,
        summary: 'PROJECT_DERIVED_TIMELINE',
        sources: [],
        batchId: 'fixture',
        taskId: 'fixture',
        agencyVersion: 'fixture',
        promptVersion: 'fixture',
      });
      let account = principal;
      let changeOnSecondRead = false;
      let reads = 0;
      const content = new HookContentStore();
      const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
        dataSource: db,
        content,
        moduleRef: { get: () => ({ getOrCreateDefault: async () => ({ id: changeOnSecondRead && ++reads > 1 ? other : account }) }) },
      }) as HookLifecycleActionExecutor;
      const execute = () => executor.execute(action('project-chronicles') as never, event, { user: principal, project, agent: '' }, { context: { query: '' } });
      expect(await execute()).toEqual({});
      await settings.update(own.id, { chroniclesEnabled: true });
      const enabled = await execute();
      expect(enabled.effects).toHaveLength(1);
      expect(content.take((enabled.effects![0] as { contentRef: string }).contentRef)).toContain('PROJECT_DERIVED_TIMELINE');
      account = other;
      expect(await execute()).toEqual({});
      account = principal;
      changeOnSecondRead = true;
      reads = 0;
      expect(await execute()).toEqual({});
      changeOnSecondRead = false;
      await settings.delete(own.id);
      expect(await execute()).toEqual({});
    } finally {
      await dbHarness.close();
    }
  });

  it('preserves warning-only retrieval in hook metadata without inserting an empty heading into the model context', async () => {
    const executor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
      memories: { buildContext: async () => ({ warnings: [warning] }) },
    }) as HookLifecycleActionExecutor;
    expect(await executor.execute(action('project-memory') as never, event, { user: 'u', project: 'p', agent: '' }, {})).toEqual({
      metadata: { memoryWarnings: [warning] },
    });
  });

  it('records degraded principal memory in the trace while returning the original bundle', async () => {
    const entries: unknown[][] = [];
    const bundle = { warnings: [warning] };
    const adapter = new MemoryContextAdapter(
      { execute: async () => bundle } as never,
      { appendExecutionEvent: async (...args: unknown[]) => entries.push(args) } as never,
    );
    expect(await adapter.buildContext({ query: '', traceId: 'trace' })).toBe(bundle);
    expect(entries).toHaveLength(1);
    expect(entries[0]![0]).toBe('trace');
    expect(entries[0]![1]).toMatchObject({ type: 'memory.context.degraded', status: 'degraded', payload: { warnings: [warning] } });
    entries.length = 0;
    await adapter.buildContext({ query: '' });
    expect(entries).toHaveLength(0);
  });

  it('writes a visible degradation event for completed hook retrieval warnings with a stable idempotency key', async () => {
    const dbHarness = await createLilkaDbHarness();
    const db = dbHarness.dataSource;
    try {
      const projectId = randomUUID();
      await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Trace fixture' });
      const entries: Array<[string, Record<string, unknown>]> = [];
      const writer = new HookLifecycleTraceWriter(db, {
        appendExecutionEvent: async (traceId: string, entry: Record<string, unknown>) => entries.push([traceId, entry]),
      } as never);
      await writer.record(
        {
          hookExecutionId: 'hook',
          actionExecutionId: 'execution',
          actionId: 'retrieval',
          planRevision: '1',
          event: 'user_message_before',
          status: 'completed',
          attempt: 1,
          condition: null,
          effectTypes: [],
          identity: {},
          metadata: { memoryWarnings: [warning] },
          errorCode: null,
          cancellationReason: null,
        },
        { ...event, projectId, runId: randomUUID() },
      );
      expect(entries.map((entry) => entry[1].type)).toEqual(['hook.action.completed', 'memory.context.degraded']);
      expect(entries[1]![1]).toMatchObject({ idempotencyKey: 'hook:retrieval:1:memory-degraded', payload: { warnings: [warning] } });
    } finally {
      await dbHarness.close();
    }
  });

  it('does not retry a successful hook when the additive memory diagnostic cannot be persisted', async () => {
    const dbHarness = await createLilkaDbHarness();
    const db = dbHarness.dataSource;
    try {
      const projectId = randomUUID();
      await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Diagnostic fault fixture' });
      const writer = new HookLifecycleTraceWriter(db, {
        appendExecutionEvent: async (_id: string, entry: { type: string }) => {
          if (entry.type === 'memory.context.degraded') throw new Error('fixture storage failure');
        },
      } as never);
      let calls = 0;
      const result = await new HookRuntimeCoordinator().execute({
        plan: {
          event: 'tool_calling_after',
          revision: '1',
          definitions: [
            {
              id: 'd',
              actions: [{ id: 'a', applicable: true, expression: 'always', config: {}, failurePolicy: { kind: 'retry', maxAttempts: 2, delayMs: 0 } }],
            },
          ],
        },
        state: { toolOutput: { value: 'before' } },
        executeAction: async () => {
          calls++;
          return {
            metadata: { memoryWarnings: [warning] },
            effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/value', value: 'after' }] }],
          };
        },
        onEvent: (runtime) => writer.record(runtime, { ...event, projectId, runId: 'diagnostic-fixture' }),
      });
      expect(calls).toBe(1);
      expect(result.state).toEqual({ toolOutput: { value: 'after' } });
      expect(result.events.map(({ status }) => status)).toEqual(['started', 'completed']);
    } finally {
      await dbHarness.close();
    }
  });

  it('keeps a recoverable memory bundle when its trace diagnostic fails', async () => {
    const bundle = { warnings: [warning] };
    const adapter = new MemoryContextAdapter(
      { execute: async () => bundle } as never,
      {
        appendExecutionEvent: async () => {
          throw new Error('fixture trace failure');
        },
      } as never,
    );
    expect(await adapter.buildContext({ query: '', traceId: 'trace' })).toBe(bundle);
  });
});

describe('task context assembly and transport', () => {
  it('delivers scoped assembly sources, original mission and explicit skill to a local native provider and ACP instructions', async () => {
    const workspace = createTempWorkspace('lilka-task-context-');
    const dbHarness = await createLilkaDbHarness();
    const db = dbHarness.dataSource;
    const requests: Array<{ tools: Array<{ function: { name: string } }> }> = [];
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        requests.push((await request.json()) as { tools: Array<{ function: { name: string } }> });
        const chunk = {
          id: 'fixture',
          object: 'chat.completion.chunk',
          created: 0,
          model: 'local-fixture',
          choices: [{ index: 0, delta: { content: 'CONTEXT_VERIFIED' }, finish_reason: null }],
        };
        return new Response(
          `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      },
    });
    try {
      const user = randomUUID();
      const project = randomUUID();
      const agentId = randomUUID();
      const taskId = randomUUID();
      workspace.writeFile('.agents/agents.md', 'AGENTS_TASK_MARKER');
      await db.getRepository(ProjectEntity).save({ id: project, name: 'Context fixture', ownerId: user, localFolderPath: workspace.root });
      await db.getRepository(AgentEntity).save({ id: agentId, name: 'Context agent', scopeProjectId: project });
      await db.getRepository(TaskEntity).save({ id: taskId, projectId: project, input: 'ORIGINAL_MISSION' });
      await db.getRepository(HistorySettingEntity).save({
        principalId: user,
        scopeType: 'project',
        scopeId: project,
        deviceId: randomUUID(),
        policy: {} as never,
        rules: [],
        enabledAfter: new Date(0),
        chroniclesEnabled: true,
      });
      await db.getRepository(ChronicleEntity).save({
        scopeType: MemoryStoreScopeType.PROJECT,
        scopeId: project,
        localDate: '2026-10-17',
        revision: 1,
        summary: 'CHRONICLE_TASK_MARKER',
        sources: [],
        batchId: 'fixture',
        taskId,
        agencyVersion: 'fixture',
        promptVersion: 'fixture',
      });
      const content = new HookContentStore();
      const store = new NativeMemoryStoreService(db);
      const scopeInput = (type: MemoryStoreScopeType) => ({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type, id: type === MemoryStoreScopeType.USER ? user : project },
        ...(type === MemoryStoreScopeType.PROJECT ? { project: { id: project } } : {}),
      });
      for (const [type, prefix] of [
        [MemoryStoreScopeType.USER, 'USER'],
        [MemoryStoreScopeType.PROJECT, 'PROJECT'],
      ] as const) {
        await store.write(scopeInput(type), { path: 'memory.md', body: `${prefix}_PRINCIPAL_MARKER` });
        await store.write(scopeInput(type), { path: 'facts/retrieved.md', body: `${prefix}_RETRIEVED_MARKER` });
      }
      const memoryService = new MemoryContextService(
        store,
        db.getRepository(ProjectEntity),
        { execute: async () => ({ id: user }) } as never,
        { migrate: async () => ({ conflicts: 0 }), principalConfiguration: async () => ({ pending: false }) } as never,
        noopLogger as never,
        { retrieve: async (input: never) => ({ records: [await store.read(input, 'facts/retrieved.md')].filter(Boolean) }) } as never,
      );
      const memories = { buildContext: (input: never) => memoryService.build(input) };
      const actionExecutor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), {
        dataSource: db,
        moduleRef: { get: () => ({ getOrCreateDefault: async () => ({ id: user }) }) },
        content,
        memories,
        knowledge: { buildContext: async () => 'KNOWLEDGE_TASK_MARKER' },
        portableRoots: { resolveForProject: async () => ({ root: workspace.path('.agents'), mode: 'embedded' }) },
        portableFiles: { readText: async (root: string, path: string) => readFile(join(root, path), 'utf8') },
      }) as HookLifecycleActionExecutor;
      const repo = new HookConfigurationRepository(db);
      for (const source of ['agents-md', 'project-chronicles', 'knowledge', 'user-memory', 'project-memory']) {
        await repo.createDefinition(
          {
            ownerType: 'project',
            ownerId: project,
            event: 'user_message_before',
            resolution: 'compose',
            enabled: true,
            order: 0,
            condition: null,
            revision: 1,
          },
          [
            {
              id: randomUUID(),
              kind: 'retrieval',
              enabled: true,
              order: 0,
              condition: null,
              revision: 1,
              config: {
                id: randomUUID(),
                kind: 'retrieval',
                enabled: true,
                order: 0,
                condition: null,
                source: { type: 'retrieval', id: source },
                queryTemplate: '{{prompt}}',
                limit: 5,
              },
              failurePolicy: { kind: 'stop' },
            },
          ] as never,
        );
      }
      const boundaries: Array<{ operationKind?: string; userMessageCount?: number; conversationId?: string; eventName?: string }> = [];
      const sink = new ScopedLifecycleSink(
        db,
        async () => user,
        (action, event, scope, state) => actionExecutor.execute(action, event, scope, state),
        undefined,
        (event) => {
          boundaries.push(event);
        },
      );
      const hooks = new ConversationContextHookService(new ScopedConversationContextPlanExecutor(sink, content));
      const localModel = createOpenAI({ apiKey: 'local-fixture', baseURL: `http://127.0.0.1:${server.port}/v1` }).chat('local-fixture');
      const skill = { id: randomUUID(), name: 'Explicit fixture', description: 'Skill fixture', files: [{ path: 'SKILL.md', content: 'EXPLICIT_TASK_SKILL' }] };
      const resolver = { resolve: async () => ({ skills: [skill], toolPermissions: [] }) };
      const ai = new AiAdapter(
        noopLogger as never,
        { getModelInstanceAsync: async () => localModel } as never,
        {
          buildToolSet: async () => ({
            list_tools: {
              description: 'List permitted tool groups',
              inputSchema: jsonSchema({ type: 'object', properties: {} }),
              execute: async () => ({ groups: [] }),
            },
            search_tools: { description: 'Discover permitted tools', inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => [] },
            execute_tools: { description: 'Execute discovered tool', inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => ({}) },
          }),
        } as never,
        {} as never,
        {} as never,
        new AiStreamMapper(),
        new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, noopLogger as never),
        new AiStreamLogRedactorService(),
        resolver as never,
        {} as never,
        new A2uiResponseStreamService(new A2uiMessageValidationService()),
      );
      const model = { id: randomUUID(), name: 'local-fixture', supportsTools: true, contextWindow: 128000 };
      const agent = {
        id: agentId,
        name: 'Context agent',
        systemPrompt: 'IDENTITY_MARKER',
        model,
        resolvedExecutionSequence: [{ type: 'model', entity: model }],
      };
      const backendInputs: unknown[] = [];
      const useCase = Object.assign(Object.create(GenerateTaskStepMessageUseCase.prototype), {
        logger: noopLogger,
        fallbackContinuation: new FallbackContinuationService(),
        acpUserPromptCoordinator: { hasPending: () => false },
        contextHooks: hooks,
        resolveStepContext: async () => ({
          id: null,
          name: 'Review role',
          description: 'ROLE_MARKER',
          agentId,
          agencyWorkflow: { description: 'AGENCY_GOAL_MARKER', members: [] },
          allowedNextStepIds: ['next-step'],
        }),
        agentService: { queryAgentById: async () => agent },
        promptDirectiveResolver: {
          resolve: async (prompt: string) => ({
            prompt,
            originalPrompt: prompt,
            explicitSkills: [skill],
            parts: [{ type: 'file', mediaType: 'text/markdown', url: `skill://${skill.id}/SKILL.md`, textPreview: 'EXPLICIT_TASK_SKILL' }],
          }),
        },
        localAttachmentResolver: { resolve: async () => [] },
        userSettingsService: { getOrCreateDefault: async () => ({ id: user, defaultTimeout: 30_000 }) },
        userPromptParser: { parse: (text: string) => [{ type: 'text', text }] },
        memoryContext: memories,
        knowledgeContext: {
          prepareContext: async () => {
            throw new Error('Knowledge must not be retrieved twice');
          },
        },
        capabilityResolver: resolver,
        aiContract: {
          generateStream: (params: never) => {
            backendInputs.push(params);
            return ai.generateStream(params);
          },
        },
        streamCollector: new AssistantStreamCollectorService(),
        messageStream: { publishTaskChunk() {} },
        streamIdlePauseTracker: { clear() {}, enter() {}, exit() {}, isPaused: () => false, observeStreamChunk() {} },
        messagesRepository: {
          createUserTaskMessage: async () => ({ id: randomUUID() }),
          createAssistantTaskMessage: async () => ({ id: randomUUID() }),
          updateMessage: async () => {},
        },
      }) as GenerateTaskStepMessageUseCase;
      const result = await useCase.execute({
        taskId,
        projectId: project,
        agentId,
        input: 'HANDOFF_INPUT',
        inputSource: 'previous-step-output',
        originalTaskInput: 'ORIGINAL_MISSION',
        context: { currentPath: workspace.root },
      });
      expect(result.output).toBe('CONTEXT_VERIFIED');
      expect(requests).toHaveLength(1);
      const nativePayload = JSON.stringify(requests[0]);
      for (const marker of [
        'IDENTITY_MARKER',
        'AGENCY_GOAL_MARKER',
        'ROLE_MARKER',
        'ORIGINAL_MISSION',
        'HANDOFF_INPUT',
        'AGENTS_TASK_MARKER',
        'CHRONICLE_TASK_MARKER',
        'KNOWLEDGE_TASK_MARKER',
        'USER_PRINCIPAL_MARKER',
        'PROJECT_PRINCIPAL_MARKER',
        'USER_RETRIEVED_MARKER',
        'PROJECT_RETRIEVED_MARKER',
        'EXPLICIT_TASK_SKILL',
      ]) {
        expect(nativePayload).toContain(marker);
      }
      for (const marker of ['EXPLICIT_TASK_SKILL', 'AGENTS_TASK_MARKER', 'CHRONICLE_TASK_MARKER', 'KNOWLEDGE_TASK_MARKER']) {
        expect(nativePayload.match(new RegExp(marker, 'g'))).toHaveLength(1);
      }
      expect(nativePayload).toContain('USER memory retrieval (private');
      expect(nativePayload).toContain('PROJECT memory retrieval (active project only)');
      expect(requests[0]!.tools.map((tool) => tool.function.name)).toEqual(['list_tools', 'search_tools', 'execute_tools']);
      expect(await db.getRepository(ConversationEntity).count()).toBe(0);
      const acpInputs: Array<Record<string, unknown>> = [];
      (agent as Record<string, unknown>).resolvedExecutionSequence = [{ type: 'acp', entity: { id: randomUUID(), name: 'Local deterministic ACP' } }];
      (useCase as unknown as Record<string, unknown>).acpStream = {
        generateStream: async function* (params: Record<string, unknown>) {
          acpInputs.push(params);
          yield { type: 'text-delta', text: 'ACP_VERIFIED' };
          return { text: 'ACP_VERIFIED', streamParts: [] };
        },
      };
      const acpResult = await useCase.execute({
        taskId,
        projectId: project,
        agentId,
        input: 'HANDOFF_INPUT',
        inputSource: 'previous-step-output',
        originalTaskInput: 'ORIGINAL_MISSION',
        context: { currentPath: workspace.root },
      });
      expect(acpResult.output).toBe('ACP_VERIFIED');
      expect(acpInputs).toHaveLength(1);
      const params = acpInputs[0]!;
      expect(params.suppliedSkillIds).toEqual([]);
      const acp = Object.create(AcpStreamAdapter.prototype) as {
        buildInstructionBlocks: (...args: unknown[]) => unknown;
        buildTransportPrompt: (...args: unknown[]) => string;
      };
      const blocks = acp.buildInstructionBlocks(
        agent,
        [skill],
        params.agencyContext,
        params.memoryContext,
        params.conversationContext,
        params.knowledgeContext,
        params.sessionContext,
        params.taskMissionContext,
        true,
        undefined,
        false,
        'HANDOFF_INPUT',
        params.suppliedSkillIds,
      );
      const acpPayload = acp.buildTransportPrompt([], params.userPrompt, blocks);
      for (const marker of [
        'ORIGINAL_MISSION',
        'AGENTS_TASK_MARKER',
        'CHRONICLE_TASK_MARKER',
        'KNOWLEDGE_TASK_MARKER',
        'USER_PRINCIPAL_MARKER',
        'PROJECT_PRINCIPAL_MARKER',
        'USER_RETRIEVED_MARKER',
        'PROJECT_RETRIEVED_MARKER',
      ]) {
        expect(acpPayload).toContain(marker);
      }
      expect(acpPayload.match(/EXPLICIT_TASK_SKILL/g)).toHaveLength(1);
      const captured = await hooks.capture({ projectId: project, agentId, taskId, generationRunId: randomUUID(), prompt: 'Custom instruction fixture' });
      (useCase as unknown as Record<string, unknown>).contextHooks = { capture: async () => ({ ...captured, instructions: 'CUSTOM_INSTRUCTIONS_ONLY' }) };
      await useCase.execute({ taskId, projectId: project, agentId, input: 'Custom hook should not hide AGENTS' });
      expect(acpInputs[1]!.suppliedSkillIds).toEqual([skill.id]);
      expect(acpInputs[1]!.sessionContext).toBe('CUSTOM_INSTRUCTIONS_ONLY');
      expect(acpInputs[1]!.guideContext).toBeUndefined();

      expect(boundaries.every((event) => event.operationKind === 'assembly' && event.userMessageCount === undefined && !event.conversationId)).toBe(true);
      expect(boundaries.some((event) => event.eventName === 'agent_message_after')).toBe(false);
      await db.getRepository(TaskEntity).update(taskId, { projectId: randomUUID() });
      await expect(hooks.capture({ projectId: project, agentId, taskId, generationRunId: randomUUID(), prompt: 'Isolated mismatch' })).rejects.toThrow(
        'HOOK_TASK_PROJECT_MISMATCH',
      );
    } finally {
      server.stop(true);
      await dbHarness.close();
      workspace.cleanup();
    }
  });
});
