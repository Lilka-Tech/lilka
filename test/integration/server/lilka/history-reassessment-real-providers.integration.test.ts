import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource, IsNull } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryReassessmentService } from '@/server/lilka/memories/domain/services/history-reassessment.service';
import { HistoryReassessmentApplicationService } from '@/server/lilka/memories/domain/services/history-reassessment-application.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { reassessmentProviderOperation, reassessmentProviderState } from '@/server/lilka/memories/domain/services/reassessment-provider-operation';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';

it('persists replacement/removal through the real native SQLite store', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-reassessment-real-'));
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const db = await new DataSource({
    type: 'sqlite',
    database: join(directory, 'fixture.sqlite'),
    synchronize: true,
    entities: [CurationBatchEntity, ChronicleEntity, HistorySourceEntity, HistorySettingEntity, HistoryDeletionEntity, MemoryCurationWriteEntity],
  }).initialize();
  const store = new NativeMemoryStoreService(db),
    projection = new NativeMemoryProjectionService(store);
  projection.root = async (input) => join(directory, input.scope.id, 'memory');
  const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
  const tasks = new Map<string, any>();
  // Only task lookup and principal resolution are fixtures. Authorization,
  // publication, application, finalization, SQLite and providers are real code.
  const taskDb = new Proxy(db, {
    get(target, key) {
      if (key === 'getRepository')
        return (entity: unknown) =>
          entity === TaskEntity
            ? {
                findOneBy: async ({ id }: { id: string }) => tasks.get(id) ?? null,
              }
            : target.getRepository(entity as any);
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  try {
    for (const backend of [MemoryBackendKind.OPERATIONAL]) {
      const principalId = randomUUID(),
        deviceId = randomUUID();
      const scope = { type: MemoryStoreScopeType.USER, id: principalId };
      const settings = db.getRepository(HistorySettingEntity);
      await settings.save({
        principalId,
        deviceId,
        scopeType: 'user',
        scopeId: principalId,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(),
      });
      const history = {
        principal: async () => principalId,
        setting: async () => settings.findOneByOrFail({ principalId }),
        expire: async () => 0,
        readSource: async (id: string) => ({
          source: await db.getRepository(HistorySourceEntity).findOneByOrFail({ id }),
          content: { text: 'Synthetic remaining evidence' },
          screenshot: null,
        }),
      } as any;
      const reassessment = new HistoryReassessmentService(taskDb, new CurationBatchService(db), history, gateway);
      let loseMutationResponse = false,
        mutationCalls = 0;
      const interruptedGateway = new Proxy(gateway, {
        get(target, key) {
          if (key === 'callTool')
            return async (call: any) => {
              const result = await target.callTool(call);
              if (call.access.some((access: string) => access !== 'read')) {
                mutationCalls++;
                if (loseMutationResponse) {
                  loseMutationResponse = false;
                  throw new Error('Synthetic lost response after real provider mutation');
                }
              }
              return result;
            };
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const application = new HistoryReassessmentApplicationService(db, reassessment, history, interruptedGateway);
      const sources = db.getRepository(HistorySourceEntity);
      const removed = await sources.save({
        principalId,
        deviceId,
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'fixture-not-read',
        byteSize: 0,
        state: 'deleted',
      });
      const retained = await sources.save({
        principalId,
        deviceId,
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'b'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'fixture-not-read',
        byteSize: 0,
        state: 'available',
      });
      await gateway.listTools({ backend, scope, access: ['read', 'write'] });
      const request = {
        path: 'facts/reassessment.md',
        body: 'Original synthetic fact.',
      };
      const operation = 'memory_write_page';
      const initialResult = await gateway.callTool({
        backend,
        scope,
        access: ['write'],
        name: operation,
        args: { ...request, expectedRevision: 0 },
      });
      const audits = db.getRepository(MemoryCurationWriteEntity);
      let current = await audits.save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend,
        scopeType: scope.type,
        scopeId: principalId,
        operation,
        request,
        requestHash: randomUUID(),
        sourceIds: [removed.id, retained.id],
        status: 'completed',
        result: initialResult,
      });
      const movedPath = 'facts/moved-reassessment.md';
      await store.move({ backend, scope }, { path: request.path, toPath: movedPath, expectedRevision: 1 });
      await store.write({ backend, scope }, { path: request.path, body: request.body, expectedRevision: 0 });
      for (const outcome of ['replace', 'remove'] as const) {
        const deletionRepo = db.getRepository(HistoryDeletionEntity);
        const deletion = await deletionRepo.save({
          principalId,
          requestKey: randomUUID(),
          sourceIds: [removed.id],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: current.id,
              backend,
              scopeType: scope.type,
              scopeId: principalId,
              removedSourceIds: [removed.id],
              retainedSourceIds: [retained.id],
              action: 'reassess',
              state: 'pending',
              residuals: 'not-inspected',
            },
          ],
        });
        const input =
          outcome === 'replace'
            ? {
                outcome,
                content: 'Reassessed synthetic fact. Ação 🧠|x.',
                sourceIds: [retained.id],
                reviewedSourceIds: [retained.id],
              }
            : {
                outcome,
                reason: 'Synthetic fixture exercises no supported content',
                reviewedSourceIds: [retained.id],
              };
        const staged = await new HistoryReassessmentService(db, new CurationBatchService(db), history).enqueue(deletion.id, current.id);
        const batchId = staged.id;
        let taskId = '';
        const modules = {
          get: (token: unknown) => {
            if (token === HistoryReassessmentService) return reassessment;
            if (token === HistoryReassessmentApplicationService) return application;
            if (token === CreateTaskUseCase)
              return {
                execute: async (created: any) => {
                  taskId = randomUUID();
                  tasks.set(taskId, {
                    ...created,
                    id: taskId,
                    status: 'pending',
                  });
                  expect(created.input).toContain('publish_reassessment_decision');
                  expect(created.triggerExecution.curation.reassessment).toEqual({ deletionId: deletion.id, writeId: current.id });
                  return { task: tasks.get(taskId) };
                },
              };
            if (token === ExecuteTaskUseCase)
              return {
                execute: async (id: string) => {
                  tasks.get(id).status = 'running';
                  if (!(await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).reassessmentDecision) {
                    const candidate = await reassessment.readRecord(id);
                    expect(candidate.role).toBe('candidate-not-evidence');
                    expect(candidate.content).toBe((current.request!.body ?? current.request!.content) as string);
                    expect(candidate.nextOffset).toBeNull();
                  }
                  await reassessment.publishDecision(id, input);
                  tasks.get(id).status = 'completed';
                },
              };
            throw new Error(`Unexpected executor dependency: ${String(token)}`);
          },
        };
        const runner = new HistoryCurationService(
          taskDb,
          history,
          new CurationBatchService(db),
          modules as any,
          {
            collect: async () => {
              throw new Error('Reassessment must not collect fresh sources');
            },
          } as any,
        );
        runner.validateAgency = async () => {}; // Model execution is a fixture, not runtime model validation.
        const plan = reassessmentProviderOperation(current, input);
        try {
          mutationCalls = 0;
          loseMutationResponse = true;
          expect(await runner.runReassessment(batchId)).toEqual({
            processed: 0,
          });
          const interrupted = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
          expect(interrupted.state).toBe('partial');
          expect(interrupted.reassessmentApplication?.state).toBe('unknown');
          const previousTaskId = taskId;
          expect(mutationCalls).toBe(1);
          // Lose both live provider transport and SQLite connection before retry.
          // Task execution remains a fixture; the unknown intent and decision
          // must survive in the real database and provider store, not a cache.
          await gateway.disconnect((await gateway.status({ backend, scope })).processKey);
          expect((await gateway.status({ backend, scope })).status).toBe('ready');
          await db.destroy();
          await db.initialize();
          const recovered = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
          expect(recovered.reassessmentDecision).toEqual(interrupted.reassessmentDecision);
          expect(recovered.reassessmentApplication).toEqual(interrupted.reassessmentApplication);
          const retry = await new HistoryReassessmentService(db, new CurationBatchService(db), history).enqueue(deletion.id, current.id, {
            resumeInterrupted: true,
          });
          expect(retry.id).toBe(batchId);
          expect(retry.reassessmentDecision).toEqual(interrupted.reassessmentDecision);
          expect(await runner.runReassessment(batchId)).toEqual({
            processed: 1,
          });
          expect(taskId).not.toBe(previousTaskId);
          expect(mutationCalls).toBe(1);
          await expect(reassessment.authorizeTask(previousTaskId, 'application')).rejects.toThrow('lease');
        } finally {
          await runner.onModuleDestroy();
        }
        const finalized = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
        expect(finalized.state).toBe('completed');
        expect(finalized.reassessmentApplication?.finalizedAt).toBeDefined();
        expect((await audits.findOneByOrFail({ id: current.id })).supersededByBatchId).toBe(batchId);
        const deletionAfter = await deletionRepo.findOneByOrFail({
          id: deletion.id,
        });
        expect(deletionAfter.providerOperations[0]!.state).toBe(outcome === 'replace' ? 'reassessed' : 'logical-removed');
        expect(deletionAfter.providerOperations[0]!.residuals).toBe('not-inspected');
        expect(deletionAfter.state).toBe('provider-pending');
        let result: unknown;
        let error: unknown;
        try {
          result = await gateway.callTool({
            backend,
            scope,
            access: ['read'],
            ...plan.read,
          });
        } catch (failure) {
          error = failure;
        }
        expect(reassessmentProviderState(plan, result, error)).toBe('desired');
        expect((await store.read({ backend, scope }, request.path))?.body).toBe(request.body);
        expect((await store.read({ backend, scope }, movedPath))?.body ?? null).toBe(outcome === 'replace' ? plan.desired : null);
        const active = await audits.findBy({
          backend,
          scopeId: principalId,
          supersededByBatchId: IsNull(),
        });
        expect(active.length).toBe(outcome === 'replace' ? 1 : 0);
        if (outcome === 'replace') {
          current = active[0]!;
          expect(current.sourceIds).toEqual([retained.id]);
        }
        tasks.get(taskId).status = 'completed';
        await expect(application.apply(taskId, true)).rejects.toThrow('lease');
      }
    }
  } finally {
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
