import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';

(process.env.LILKA_HISTORY_REAL_PROVIDERS ? it : it.skip)(
  'serializes concurrent turn reactions and persists isolated User/Project ai-memory records',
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
      entities: [HistorySettingEntity, HistorySourceEntity, CurationBatchEntity, MemoryCurationWriteEntity, ChronicleEntity],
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
      const sourceRepo = db.getRepository(HistorySourceEntity);
      const runs = new Map<string, { source: HistorySourceEntity; scopeType: MemoryStoreScopeType; marker: string }>();
      const markers = new Map<MemoryStoreScopeType, string>();
      for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
        const targetId = scopeType === MemoryStoreScopeType.USER ? principalId : projectId;
        const marker = `Hook memory ${scopeType} ${randomUUID()}`;
        const runId = randomUUID();
        markers.set(scopeType, marker);
        const setting = await settings.save({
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
        const source = await sourceRepo.save({
          principalId,
          deviceId: setting.deviceId,
          sourceKey: `turn:${runId}`,
          kind: 'conversation',
          projectId: scopeType === MemoryStoreScopeType.PROJECT ? projectId : null,
          policyVersion: 1,
          hash: randomUUID().replaceAll('-', '').padEnd(64, 'a'),
          observedAt: new Date(),
          localDate: '2026-09-23',
          textPath: 'fixture-source',
          byteSize: marker.length,
          state: 'available',
        });
        runs.set(runId, { source, scopeType, marker });
      }
      const history = {
        principal: async () => principalId,
        setting: async (id?: string) => settings.findOneByOrFail({ scopeType: id ? 'project' : 'user', scopeId: id ?? principalId }),
        expire: async () => 0,
      };
      const sources = {
        projectForGenerationRun: async (id: string) => {
          expect(runs.get(id)?.scopeType).toBe(MemoryStoreScopeType.PROJECT);
          return projectId;
        },
        collectGenerationRun: async (id: string, idProject?: string) => {
          const run = runs.get(id)!;
          expect(idProject).toBe(run.scopeType === MemoryStoreScopeType.PROJECT ? projectId : undefined);
          return [run.source];
        },
      };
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
                const marker = markers.get(target.type)!;
                const request = { path: 'facts/hook-turn.md', body: marker };
                await gateway.callTool({
                  backend: MemoryBackendKind.OPERATIONAL,
                  scope: target,
                  project: target.type === MemoryStoreScopeType.PROJECT ? project : undefined,
                  access: ['write'],
                  name: 'memory_write_page',
                  args: request,
                });
                const batch = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: task.triggerExecution.curation.batchId });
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
        const [userRunId, projectRunId] = [...runs.keys()];
        expect(await Promise.all([curation.runGenerationMemory(userRunId!, 'user'), curation.runGenerationMemory(projectRunId!, 'project')])).toEqual([
          { processed: 1 },
          { processed: 1 },
        ]);
        expect(await curation.runGenerationMemory(userRunId!, 'user')).toEqual({ processed: 0 });
        expect(await curation.runGenerationMemory(projectRunId!, 'project')).toEqual({ processed: 0 });
        expect(tasks.size).toBe(2);
        expect((await db.getRepository(CurationBatchEntity).find()).map((batch) => batch.state)).toEqual(['completed', 'completed']);
        expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(2);
        const readback: string[] = [];
        for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
          const target = { type: scopeType, id: scopeType === MemoryStoreScopeType.USER ? principalId : projectId };
          const result = await gateway.callTool({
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
