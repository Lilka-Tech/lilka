import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions';
import { ReactionActionHandlerRegistry } from '@/server/lilka/hooks/application/reactions/reaction-action-handler.registry';
import { TypeOrmReactionExecutor } from '@/server/lilka/hooks/application/reactions/typeorm-reaction.executor';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain/entities/hook-reaction-dispatch.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryLilkaSourceService } from '@/server/lilka/memories/domain/services/history-lilka-source.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

(process.env.LILKA_HISTORY_REAL_PROVIDERS ? it : it.skip)(
  'persists completed conversation turn memory through the durable Hook reaction and reloads isolated User/Project ai-memory records',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'hook-memory-provider-'));
    const logger = { info() {}, warn() {}, error() {}, debug() {} };
    const runtime = new MemoryRuntimeInstallService(logger as never, new MemoryRuntimeCatalogService());
    const gateway = new ScopedMemoryMcpGateway(
      logger as never,
      new MemoryStorePathService(join(directory, 'users'), join(directory, 'projects')),
      runtime,
      new MemoryMcpToolPolicyService(),
    );
    const db = await new DataSource({
      type: 'sqlite',
      database: join(directory, 'fixture.sqlite'),
      synchronize: true,
      entities: [LILKA_SQLITE_ENTITIES],
    }).initialize();
    const tasks = new Map<string, any>();
    const taskDb = new Proxy(db, {
      get(target, key) {
        if (key === 'getRepository')
          return (entity: unknown) =>
            entity === TaskEntity ? { findOneBy: async ({ id }: { id: string }) => tasks.get(id) ?? null } : target.getRepository(entity as never);
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    try {
      const principalId = randomUUID();
      const projectId = randomUUID();
      const project = { id: projectId, localFolderPath: directory };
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
        },
        setting: async (id?: string) => settings.findOneByOrFail({ scopeType: id ? 'project' : 'user', scopeId: id ?? principalId }),
        expire: async () => 0,
      };
      const sourceContent = new Map<string, unknown>();
      const files = {
        write: async (_principal: string, path: string, content: unknown) => {
          sourceContent.set(path, content);
        },
        remove: async (_principal: string, path: string) => {
          sourceContent.delete(path);
        },
      };
      const sources = new HistoryLilkaSourceService(db, history as never, files as never);
      const modules = {
        get: (token: unknown) => {
          if (token === CreateTaskUseCase)
            return {
              execute: async (created: any) => {
                expect(created.agencyId).toBe('00000000-0000-4000-8000-000000000101');
                const task = { ...created, id: randomUUID(), status: 'pending' };
                tasks.set(task.id, task);
                return { task };
              },
            };
          if (token === ExecuteTaskUseCase)
            return {
              execute: async (id: string) => {
                const task = tasks.get(id)!;
                const target = task.triggerExecution.curation.target as { type: MemoryStoreScopeType; id: string };
                const batch = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: task.triggerExecution.curation.batchId });
                const evidence = await Promise.all(
                  batch.sources.map(async (reference) => {
                    const source = await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: reference.id });
                    return sourceContent.get(source.textPath) as { role: string; content: string };
                  }),
                );
                expect(evidence.map((item) => item.role).sort()).toEqual(['assistant', 'user']);
                const marker = evidence.find((item) => item.role === 'user')!.content;
                const request = { path: 'facts/hook-turn.md', body: marker };
                await gateway.callTool({
                  backend: MemoryBackendKind.OPERATIONAL,
                  scope: target,
                  project: target.type === MemoryStoreScopeType.PROJECT ? project : undefined,
                  access: ['write'],
                  name: 'memory_write_page',
                  args: request,
                });
                await db.getRepository(MemoryCurationWriteEntity).save({
                  taskId: id,
                  triggerExecutionId: task.triggerExecution.id,
                  backend: MemoryBackendKind.OPERATIONAL,
                  scopeType: target.type,
                  scopeId: target.id,
                  operation: 'memory_write_page',
                  request,
                  requestHash: randomUUID(),
                  batchId: batch.id,
                  sourceIds: batch.sources.map((source) => source.id),
                  status: 'completed',
                });
                task.status = 'completed';
              },
            };
          throw new Error(`Unexpected dependency ${String(token)}`);
        },
      };
      const curation = new HistoryCurationService(taskDb as never, history as never, new CurationBatchService(db), modules as never, sources as never);
      curation.validateAgency = async () => [{ stepId: randomUUID(), agencyId: '00000000-0000-4000-8000-000000000101', stage: 'operational' }] as never;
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
        const actionExecutor = Object.assign(Object.create(HookLifecycleActionExecutor.prototype), { reactions: dispatcher }) as HookLifecycleActionExecutor;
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
            { ownerType: 'user', ownerId: principalId, boundary: 'turn', phase: 'after', resolution: 'compose', enabled: true, order: 0, revision: 1 },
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
        expect(sourceContent.size).toBe(4);
        const [userRunId, projectRunId] = [...runs.keys()];
        expect(await curation.runGenerationMemory(userRunId!, 'user')).toEqual({ processed: 0 });
        expect(await curation.runGenerationMemory(projectRunId!, 'project')).toEqual({ processed: 0 });
        expect(tasks.size).toBe(2);
        expect((await db.getRepository(CurationBatchEntity).find()).map((batch) => batch.state)).toEqual(['completed', 'completed']);
        expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(2);
        await gateway.onModuleDestroy();
        const reloadedGateway = new ScopedMemoryMcpGateway(
          logger as never,
          new MemoryStorePathService(join(directory, 'users'), join(directory, 'projects')),
          new MemoryRuntimeInstallService(logger as never, new MemoryRuntimeCatalogService()),
          new MemoryMcpToolPolicyService(),
        );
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
          readback.push(JSON.stringify(result));
        }
        expect(readback[0]).not.toEqual(readback[1]);
        await reloadedGateway.onModuleDestroy();
      } finally {
        await curation.onModuleDestroy();
      }
    } finally {
      await gateway.onModuleDestroy();
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
);
