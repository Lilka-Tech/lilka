import 'reflect-metadata';
import { describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { pendingCurationSources } from '@/server/lilka/memories/domain/services/curation-pending-sources';
import { reserveCurationRead } from '@/server/lilka/memories/domain/services/curation-read-budget';
import { listCurationSeedReviews, recordCurationSeedReview } from '@/server/lilka/memories/domain/services/curation-seed-review';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';
import { retireStaleUnwrittenCuration } from '@/server/lilka/memories/domain/services/retire-stale-curation';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { ContextCheckpointSourceEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-source.entity';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { NotificationEntity } from '@/server/lilka/notifications/domain/entities/notification.entity';
import { NotificationRepository } from '@/server/lilka/notifications/domain/repositories/notification.repository';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskTerminalService } from '@/server/lilka/tasks/domain/services/task-terminal.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { createHistoryHarness } from '../../../../harnesses/history.harness';
import { createLilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';

describe('history-curation-deadline', () => {
  it('requires current policy and keeps unavailable dependencies pending without creating model tasks', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const deviceId = randomUUID();
      const setting = await harness.seedSetting({
        principalId,
        deviceId,
        scopeType: 'user',
        scopeId: principalId,
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 2,
        enabledAfter: new Date(0),
      });
      const source = await harness.seedSource({
        principalId,
        deviceId,
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'fixture',
        byteSize: 0,
        state: 'available',
      });
      const batches = harness.curationBatchService;
      const batch = await batches.enqueue({
        purpose: 'chronicle',
        authority: { principalId, target: { type: 'user', id: principalId }, policyVersion: 1 },
        sources: [{ id: source.id, kind: 'conversation', hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      });
      const get = mock(() => {
        throw new Error('No task should be created');
      });
      const service = new HistoryCurationService(
        db,
        { setting: async () => setting, expire: async () => 0 } as any,
        batches,
        { get } as any,
        { collect: async () => 0 } as any,
      );
      const validateAgency = mock(async () => {});
      service.validateAgency = validateAgency;
      expect(await service.run()).toEqual({ processed: 0 });
      expect(get).not.toHaveBeenCalled();
      expect(validateAgency).not.toHaveBeenCalled();
      const stale = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
      expect(stale.state).toBe('failed');
      expect(stale.attempts).toBe(0);
      expect(stale.errorCode).toBe('CURATION_POLICY_REAUTHORIZATION_REQUIRED');
      await db.getRepository(CurationBatchEntity).update(batch.id, { state: 'pending', authority: { ...stale.authority, policyVersion: setting.version } });
      service.validateAgency = async () => {
        throw new Error('fixture dependencies unavailable');
      };
      expect(await service.run()).toEqual({ processed: 0 });
      expect(await service.run()).toEqual({ processed: 0 });
      const waiting = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
      expect(waiting.state).toBe('pending');
      expect(waiting.errorCode).toBe('CURATION_DEPENDENCIES_UNAVAILABLE');
      expect(waiting.attempts).toBe(0);
      expect(get).not.toHaveBeenCalled();
      service.validateAgency = async () => {};
      let admitted: CurationBatchEntity | undefined;
      get.mockImplementation(
        () =>
          ({
            execute: async () => {
              admitted = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id });
              // Deliberately stop at task creation: this test proves admission recovery,
              // not a successful model execution or provider write.
              throw new Error('fixture stops after recovered admission');
            },
          }) as never,
      );
      expect(await service.run()).toEqual({ processed: 0 });
      expect(admitted?.state).toBe('running');
      expect(admitted?.errorCode).toBeNull();
      expect(admitted?.attempts).toBe(1);
      expect(get).toHaveBeenCalledTimes(1);
      expect(await db.getRepository(CurationBatchEntity).count()).toBe(1);
      expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe('unknown');
      expect(await service.run()).toEqual({ processed: 0 });
      expect(get).toHaveBeenCalledTimes(1);
      await service.onModuleDestroy();
    } finally {
      await harness.close();
    }
  });

  for (const interruption of ['deadline', 'shutdown'] as const) {
    it(`revokes the batch before ${interruption} cancels an executor that never completes`, async () => {
      const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
      try {
        const db = harness.dataSource;
        const principalId = harness.getPrincipal();
        const deviceId = randomUUID();
        const setting = await harness.seedSetting({
          principalId,
          deviceId,
          scopeType: 'user',
          scopeId: principalId,
          chroniclesEnabled: true,
          policy: HistoryPolicySchema.parse({}),
          rules: [],
          version: 1,
          enabledAfter: new Date(0),
        });
        // Accelerate only the in-process fixture; public policy validation still requires 30s.
        setting.policy.maxExecutionSeconds = interruption === 'deadline' ? 0.01 : 600;
        const source = await harness.seedSource({
          principalId,
          deviceId,
          sourceKey: randomUUID(),
          kind: 'conversation',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-07',
          textPath: 'fixture',
          byteSize: 0,
          state: 'available',
        });
        await harness.curationBatchService.enqueue({
          purpose: 'chronicle',
          authority: { principalId, target: { type: 'user', id: principalId }, policyVersion: setting.version },
          sources: [{ id: source.id, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
        });
        const taskId = randomUUID();
        const cancel = mock(async (id: string, context: any) => {
          const batch = (await db.getRepository(CurationBatchEntity).find())[0]!;
          expect(batch.state).toBe('unknown');
          expect(batch.leaseToken).toBeNull();
          expect(id).toBe(taskId);
          expect(context.reason).toBe(interruption === 'deadline' ? 'curation-budget-exceeded' : 'curation-shutdown');
        });
        let started!: () => void;
        const executionStarted = new Promise<void>((resolve) => {
          started = resolve;
        });
        const modules = {
          get: (token: unknown) => {
            if (token === CreateTaskUseCase) return { execute: async () => ({ task: { id: taskId }, cloudTask: null }) };
            if (token === ExecuteTaskUseCase)
              return {
                execute: () => {
                  started();
                  return new Promise(() => {});
                },
              };
            if (token === CancelTaskUseCase) return { execute: cancel };
            throw new Error('Unexpected dependency');
          },
        };
        const service = new HistoryCurationService(
          db,
          { setting: async () => setting, expire: async () => 0 } as any,
          new CurationBatchService(db),
          modules as any,
          { collect: async () => 0 } as any,
        );
        service.validateAgency = async () => {};
        const running = service.run();
        await executionStarted;
        if (interruption === 'shutdown') await service.onModuleDestroy();
        expect(await running).toEqual({ processed: 0 });
        expect(cancel).toHaveBeenCalledTimes(1);
        expect((await db.getRepository(CurationBatchEntity).find())[0]?.errorCode).toBe('PROVIDER_OR_EXECUTION_RECONCILIATION_REQUIRED');
        await service.onModuleDestroy();
        await expect(service.run()).rejects.toThrow('History curation is already running');
      } finally {
        await harness.close();
      }
    });
  }
});

describe('history-message-revocation', () => {
  it('rejects late task message writes and updates after curation revocation without blocking ordinary messages', async () => {
    // Minimal message mapping retains real repository writes and SQLite transactions.
    const mapping = new EntitySchema({
      name: 'MessageEntity',
      target: MessageEntity,
      columns: {
        id: { type: String, primary: true, generated: 'uuid' },
        taskId: { type: String, nullable: true },
        content: { type: 'simple-json' },
      },
    });
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [mapping], synchronize: true }).initialize();
    try {
      await db.query('CREATE TABLE task_entity (id TEXT, triggerExecution TEXT)');
      await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
      const taskId = randomUUID();
      const principalId = randomUUID();
      const batchId = randomUUID();
      const authority = { batchId, principalId, target: { type: 'user', id: principalId } };
      await db.query('INSERT INTO task_entity VALUES (?,?)', [taskId, JSON.stringify({ curation: authority })]);
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'running']);
      const repository = db.getRepository(MessageEntity);
      const adapter = new MessagesRepositoryAdapter(repository, { info() {} } as any);
      const existing = await repository.save({ taskId, content: 'original synthetic evidence' });
      await adapter.updateMessage(existing.id, { content: 'authorized update' });
      await db.query('UPDATE curation_batch_entity SET state = ?', ['cancelled']);
      await expect(adapter.createUserTaskMessage(taskId, null, [])).rejects.toThrow('revoked');
      await expect(adapter.createAssistantTaskMessage(taskId, null, { text: 'late', streamParts: [] } as any)).rejects.toThrow('revoked');
      await expect(adapter.updateMessage(existing.id, { content: 'late', taskId: null })).rejects.toThrow('revoked');
      expect((await repository.findOneByOrFail({ id: existing.id })).content).toBe('authorized update');
      const ordinary = await repository.save({ content: 'ordinary conversation' });
      await adapter.updateMessage(ordinary.id, { content: 'ordinary update' });
      expect((await repository.findOneByOrFail({ id: ordinary.id })).content).toBe('ordinary update');
      await expect(adapter.updateMessage(ordinary.id, { taskId, content: 'scope reassignment' })).rejects.toThrow('revoked');
      expect(await repository.count()).toBe(2);
    } finally {
      await db.destroy();
    }
  });
});

describe('history-task-result-revocation', () => {
  it('finalizes revoked task runners without republishing output or restarting execution', async () => {
    const mapping = new EntitySchema({
      name: 'TaskEntity',
      target: TaskEntity,
      tableName: 'task_entity',
      columns: {
        id: { type: String, primary: true },
        triggerExecution: { type: 'simple-json', nullable: true },
        status: { type: String },
        output: { type: String, nullable: true },
        terminalOutcome: { type: 'simple-json', nullable: true },
        executionRunnerId: { type: String, nullable: true },
        executionHeartbeatAt: { type: Date, nullable: true },
        pendingHumanGate: { type: 'simple-json', nullable: true },
        pendingResumeRoute: { type: 'simple-json', nullable: true },
      },
    });
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [mapping], synchronize: true }).initialize();
    try {
      await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
      const id = randomUUID();
      const principalId = randomUUID();
      const batchId = randomUUID();
      const authority = { batchId, principalId, target: { type: 'user', id: principalId } };
      const repository = db.getRepository(TaskEntity);
      await repository.save({
        id,
        status: TaskStatus.RUNNING,
        triggerExecution: { curation: authority } as any,
        executionRunnerId: 'runner',
        executionHeartbeatAt: new Date(),
      });
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'running']);
      const adapter = new TaskRepositoryAdapter({ debug() {} } as any, repository);
      await expect(adapter.update({ id, triggerExecution: null } as any)).rejects.toThrow('immutable');
      const original = await repository.findOneByOrFail({ id });
      await expect(adapter.save({ ...original, triggerExecution: { curation: { ...authority, principalId: randomUUID() } } } as any)).rejects.toThrow(
        'immutable',
      );
      expect((await repository.findOneByOrFail({ id })).triggerExecution).toEqual(original.triggerExecution);
      await adapter.updateExecutionState(id, TaskStatus.RUNNING, 'authorized synthetic output');
      expect((await repository.findOneByOrFail({ id })).output).toBe('authorized synthetic output');
      await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
      await expect(adapter.resetForRetry(id)).rejects.toThrow('revoked');
      await expect(adapter.prepareForResume(id)).rejects.toThrow('revoked');
      expect((await repository.findOneByOrFail({ id })).output).toBe('authorized synthetic output');
      expect(await adapter.requeueStaleExecution(id, new Date(Date.now() + 60000))).toBe(false);
      await repository.update(id, { status: TaskStatus.PENDING });
      expect(await adapter.claimPendingExecutionLease(id, 'late-runner', new Date())).toBe(false);
      expect((await repository.findOneByOrFail({ id })).executionRunnerId).toBe('runner');
      await adapter.updateStatus(id, TaskStatus.COMPLETED);
      expect((await repository.findOneByOrFail({ id })).status).toBe(TaskStatus.CANCELLED);
      expect((await repository.findOneByOrFail({ id })).executionRunnerId).toBe('runner');
      await adapter.updateStatus(id, TaskStatus.PENDING);
      expect((await repository.findOneByOrFail({ id })).status).toBe(TaskStatus.CANCELLED);
      await adapter.updateExecutionState(id, TaskStatus.RUNNING, 'late interim output');
      const stillRunning = await repository.findOneByOrFail({ id });
      expect(stillRunning.executionRunnerId).toBe('runner');
      expect(stillRunning.output).toBe('authorized synthetic output');
      await adapter.updateExecutionState(id, TaskStatus.COMPLETED, 'late private output');
      const cancelled = await repository.findOneByOrFail({ id });
      expect(cancelled.status).toBe(TaskStatus.CANCELLED);
      expect(cancelled.output).toBe('authorized synthetic output');
      expect(cancelled.executionRunnerId).toBeNull();
      expect(cancelled.executionHeartbeatAt).toBeNull();
      await expect(adapter.update({ id, output: 'generic late output' } as any)).rejects.toThrow('revoked');
      await expect(adapter.save({ ...cancelled, output: 'saved late output', triggerExecution: null } as any)).rejects.toThrow('revoked');
      expect((await repository.findOneByOrFail({ id })).output).toBe('authorized synthetic output');
      await adapter.updateExecutionState(id, TaskStatus.RUNNING);
      expect((await repository.findOneByOrFail({ id })).status).toBe(TaskStatus.CANCELLED);
      const ordinaryId = randomUUID();
      await repository.save({ id: ordinaryId, status: TaskStatus.RUNNING });
      await adapter.updateExecutionState(ordinaryId, TaskStatus.COMPLETED, 'ordinary output');
      const ordinary = await repository.findOneByOrFail({ id: ordinaryId });
      expect(ordinary.status).toBe(TaskStatus.COMPLETED);
      expect(ordinary.output).toBe('ordinary output');
      await adapter.updateStatus(ordinaryId, TaskStatus.PENDING);
      expect((await repository.findOneByOrFail({ id: ordinaryId })).status).toBe(TaskStatus.PENDING);
      expect(await adapter.claimPendingExecutionLease(ordinaryId, 'ordinary-runner', new Date())).toBe(true);
      expect(await adapter.requeueStaleExecution(ordinaryId, new Date(Date.now() + 60000))).toBe(true);
      expect(await adapter.claimPendingExecutionLease(randomUUID(), 'missing', new Date())).toBe(false);
      const terminalId = randomUUID();
      await repository.save({ id: terminalId, status: TaskStatus.RUNNING, executionRunnerId: 'terminal-runner', triggerExecution: original.triggerExecution });
      let published = 0;
      const terminal = new TaskTerminalService(
        repository,
        {
          publishTask() {
            published++;
          },
          publish() {
            published++;
          },
        } as any,
        { warn() {} } as any,
      );
      const finished = await terminal.finalize({
        taskId: terminalId,
        executionAttemptId: 'terminal-runner',
        status: TaskStatus.COMPLETED,
        summary: 'late secret',
        failureMessage: 'late secret',
        evidence: [{ kind: 'text', ref: 'late secret' }],
      });
      expect(finished.applied).toBe(true);
      expect(finished.task?.status).toBe(TaskStatus.CANCELLED);
      expect(finished.task?.output).toBeNull();
      expect(JSON.stringify(finished.task?.terminalOutcome)).not.toContain('late secret');
      expect(published).toBe(0);
      await repository.update(terminalId, { terminalOutcome: null });
      const replay = await terminal.finalize({
        taskId: terminalId,
        executionAttemptId: 'terminal-runner',
        status: TaskStatus.COMPLETED,
        summary: 'PRIVATE_REPLAY_PAYLOAD',
        evidence: [{ kind: 'text', ref: 'PRIVATE_REPLAY_PAYLOAD' }],
      });
      expect(replay.applied).toBe(false);
      expect(JSON.stringify(replay.outcome)).not.toContain('PRIVATE_REPLAY_PAYLOAD');
      expect(replay.outcome.status).toBe(TaskStatus.CANCELLED);
    } finally {
      await db.destroy();
    }
  });
});

describe('history-notification-write', () => {
  it('queues notification persistence behind a concurrent curator transaction', async () => {
    const dbHarness = await createLilkaDbHarness({ entities: [NotificationEntity] });
    const db = dbHarness.dataSource;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const events: string[] = [];
    let held: Promise<void> | undefined;
    let notice: Promise<NotificationEntity> | undefined;
    try {
      held = runSerializedTransaction(db, async () => {
        entered();
        await gate;
        events.push('transaction');
      });
      await started;
      const repository = db.getRepository(NotificationEntity);
      const save = repository.save.bind(repository);
      repository.save = (async (value: any) => {
        events.push('notification');
        return save(value);
      }) as any;
      const notifications = new NotificationRepository(repository, { info() {} } as any);
      notice = notifications.create({ type: NotificationType.AGENCY_COMPLETED, title: 'Synthetic curator completed' });
      await new Promise((resolve) => setImmediate(resolve));
      expect(events).toEqual([]);
      release();
      await held;
      const result = await notice;
      expect(events).toEqual(['transaction', 'notification']);
      await notifications.markAsRead(result.id);
      expect(await notifications.countUnread()).toBe(0);
      expect(await repository.count()).toBe(1);
    } finally {
      release();
      await Promise.allSettled([held, notice]);
      await dbHarness.close();
    }
  });
});

describe('history-seed-preservation', () => {
  it('does not expose an obsolete version warning after the current prompt matches', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
    }).initialize();
    try {
      const targetId = randomUUID();
      await recordCurationSeedReview(db, {
        targetType: 'agent',
        targetId,
        seedVersion: 'old',
        expected: 'old seed',
        observed: 'custom',
      });
      await recordCurationSeedReview(db, {
        targetType: 'agent',
        targetId,
        seedVersion: 'current',
        expected: 'current seed',
        observed: 'current seed',
      });
      expect(await listCurationSeedReviews(db)).toEqual([]);
      expect(await db.query('SELECT seedVersion FROM curation_seed_review WHERE targetId = ?', [targetId])).toHaveLength(2);
      await recordCurationSeedReview(db, {
        targetType: 'agent',
        targetId,
        seedVersion: 'current',
        expected: 'current seed',
        observed: 'new customization',
      });
      expect((await listCurationSeedReviews(db)).map((row) => row.seedVersion)).toEqual(['current']);
    } finally {
      await db.destroy();
    }
  });
});

describe('history-snapshot-publication', () => {
  it('publishes snapshot bodies and their references atomically', async () => {
    const dbHarness = await createLilkaDbHarness({
      entities: [
        ContextSnapshotEntity,
        ContextSnapshotBodyEntity,
        ExecutionTraceEntity,
        TraceEventEntity,
        ExecutionModelCallEntity,
        ResponsePartBatchEntity,
        ContextCheckpointEntity,
        ContextCheckpointPointerEntity,
        ContextCheckpointSourceEntity,
      ],
    });
    const db = dbHarness.dataSource;
    try {
      const snapshots = db.getRepository(ContextSnapshotEntity);
      const bodies = db.getRepository(ContextSnapshotBodyEntity);
      const service = new ExecutionTraceService(
        {} as any,
        {} as any,
        {} as any,
        snapshots,
        {} as any,
        {} as any,
        {} as any,
        { sanitizeExactRecord: (value: unknown) => value, sanitizeWithMetadata: (value: unknown) => ({ value, metadata: {} }) } as any,
        bodies,
        db,
      );
      service.appendEvent = async () => null as any;
      const capture = () => (service as any).captureContextSnapshot({ id: randomUUID() }, { context: { text: 'x'.repeat(140 * 1024) } });
      await db.query("CREATE TRIGGER fail_snapshot BEFORE INSERT ON context_snapshot_entity BEGIN SELECT RAISE(ABORT, 'fixture snapshot failure'); END");
      await expect(capture()).rejects.toThrow('fixture snapshot failure');
      expect(await snapshots.count()).toBe(0);
      expect(await bodies.count()).toBe(0);
      await db.query('DROP TRIGGER fail_snapshot');
      const snapshot = await capture();
      expect(await snapshots.count()).toBe(1);
      expect(await bodies.count()).toBe(1);
      expect((await bodies.findOneByOrFail({ digest: snapshot.bodyDigest })).content).toContain('xxx');
      await db.query('CREATE TABLE task_entity (id TEXT, triggerExecution TEXT)');
      await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
      const taskId = randomUUID();
      const batchId = randomUUID();
      const principalId = randomUUID();
      const authority = { batchId, principalId, target: { type: 'user', id: principalId } };
      await db.query('INSERT INTO task_entity VALUES (?,?)', [taskId, JSON.stringify({ curation: authority })]);
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
      (service as any).tasks = { manager: db.manager };
      const lateCapture = () => (service as any).captureContextSnapshot({ id: randomUUID() }, { taskId, context: { text: 'late'.repeat(40000) } });
      await expect(lateCapture()).rejects.toThrow('revoked');
      expect(await snapshots.count()).toBe(1);
      expect(await bodies.count()).toBe(1);
      await db.query('UPDATE curation_batch_entity SET state = ?', ['running']);
      await lateCapture();
      expect(await snapshots.count()).toBe(2);
      expect(await bodies.count()).toBe(2);
      const trace = await db.getRepository(ExecutionTraceEntity).save({ projectId: principalId, taskId });
      const append = (key: string) =>
        runSerializedTransaction(db, (manager) =>
          service.appendExecutionEventWithManager(manager, trace.id, {
            type: 'tool.result',
            idempotencyKey: key,
            payload: { text: 'synthetic private result' },
          }),
        );
      await append('original');
      expect(await db.getRepository(TraceEventEntity).count()).toBe(1);
      const batches = db.getRepository(ResponsePartBatchEntity);
      const journal = new ExecutionJournalService(
        db.getRepository(ExecutionModelCallEntity),
        batches,
        service,
        { sanitizeRecord: (value: unknown) => value } as any,
        db,
      );
      const modelCallId = randomUUID();
      const occurredAt = new Date();
      const response = {
        executionId: trace.id,
        modelCallId,
        parts: [{ partIndex: 0, type: 'text-delta', occurredAt, payload: { text: 'private synthetic response' } }],
      };
      await expect(journal.appendPartBatch(response)).rejects.toThrow('Model call does not belong to execution');
      // No model call was supplied: this setup does not itself write a batch.
      expect(await batches.count()).toBe(0);
      const checkpoints = new ContextCheckpointService(
        { warn() {} } as any,
        db,
        db.getRepository(ContextCheckpointEntity),
        db.getRepository(ContextCheckpointPointerEntity),
        {} as any,
      );
      const checkpointInput = {
        ownerType: 'execution' as const,
        ownerId: trace.id,
        idempotencyKey: 'original',
        reason: 'fixture',
        sourceReferences: [],
        summary: 'private synthetic summary',
      };
      await checkpoints.append(checkpointInput);
      await db.query('UPDATE curation_batch_entity SET state = ?', ['cancelled']);
      await expect(append('late')).rejects.toThrow('revoked');
      await expect(append('original')).rejects.toThrow('revoked');
      await expect(checkpoints.append(checkpointInput)).rejects.toThrow('revoked');
      await expect(checkpoints.append({ ...checkpointInput, idempotencyKey: 'late' })).rejects.toThrow('revoked');
      expect(await db.getRepository(ContextCheckpointEntity).count()).toBe(1);
      await expect(journal.appendPartBatch(response)).rejects.toThrow('revoked');
      await batches.save({
        executionId: trace.id,
        modelCallId,
        partIndexStart: 0,
        partIndexEnd: 0,
        partCount: 1,
        byteLength: 1,
        digest: 'fixture',
        body: 'private prior response',
        firstOccurredAt: occurredAt,
        lastOccurredAt: occurredAt,
      });
      await expect(journal.appendPartBatch(response)).rejects.toThrow('revoked');
      expect(await batches.count()).toBe(1);
      expect(await db.getRepository(TraceEventEntity).count()).toBe(1);
    } finally {
      await dbHarness.close();
    }
  });
});

describe('history-stale-retirement', () => {
  it('retires only quiescent stale batches without provider intentions, preserving authority and publications', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      await db.query('CREATE TABLE task_entity (id text, status text, executionRunnerId text, projectId text, userProfileId text, triggerExecution text)');
      const principal = harness.getPrincipal();
      const id = randomUUID();
      const taskId = randomUUID();
      const authority = { principalId: principal, target: { type: 'user' as const, id: principal }, batchId: id, policyVersion: 1 };
      const repo = db.getRepository(CurationBatchEntity);
      const batch = await repo.save(repo.create({ id, batchKey: id, purpose: 'chronicle', authority, sources: [], state: 'unknown', attempts: 1 }));
      const setting = await harness.seedSetting({
        principalId: principal,
        scopeType: 'user',
        scopeId: principal,
        deviceId: randomUUID(),
        version: 2,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        enabledAfter: new Date('2026-01-01'),
      });
      const oldSource = await harness.seedSource({
        principalId: principal,
        deviceId: setting.deviceId,
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'unused',
        byteSize: 0,
        state: 'available',
      });
      const oldReference = {
        id: oldSource.id,
        kind: oldSource.kind,
        hash: oldSource.hash,
        observedAt: oldSource.observedAt.toISOString(),
        localDate: oldSource.localDate,
      };
      batch.sources = [oldReference];
      await repo.update(id, { sources: batch.sources });
      const freshSource = await db
        .getRepository(HistorySourceEntity)
        .save({ ...oldSource, id: randomUUID(), sourceKey: randomUUID(), hash: 'b'.repeat(64), policyVersion: 2 });
      const queue = harness.curationBatchService;
      const freshBatch = await queue.enqueue({
        purpose: 'chronicle',
        authority: { ...authority, policyVersion: 2 },
        sources: [{ ...oldReference, id: freshSource.id, hash: freshSource.hash }],
      });
      expect(await queue.claim(freshBatch.id, principal)).toBeNull();
      let checks = 0;
      const owner = async () => {
        checks++;
      };
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      await db.query('INSERT INTO task_entity VALUES (?, ?, ?, NULL, ?, ?)', [taskId, 'running', 'runner', principal, JSON.stringify({ curation: authority })]);
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      await db.query("UPDATE task_entity SET status = 'cancelled'");
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      await db.query('UPDATE task_entity SET executionRunnerId = NULL, userProfileId = ?', [randomUUID()]);
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      await db.query('UPDATE task_entity SET userProfileId = ?', [principal]);
      await db.getRepository(HistorySettingEntity).update(setting.id, { version: 1 });
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      await db.getRepository(HistorySettingEntity).update(setting.id, { version: 2 });
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId,
        triggerExecutionId: randomUUID(),
        backend: 'operational',
        scopeType: 'user',
        scopeId: principal,
        batchId: id,
        operation: 'memory_write_page',
        operationKey: id,
        requestHash: id,
        sourceIds: [],
        status: 'completed',
      });
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      await db.getRepository(MemoryCurationWriteEntity).delete(write.id);
      const publication = await db.getRepository(ChronicleEntity).save({
        scopeType: 'user' as any,
        scopeId: principal,
        localDate: '2026-09-07',
        revision: 1,
        summary: 'Existing result',
        sources: [],
        batchId: id,
        taskId,
        agencyVersion: 'test',
        promptVersion: 'test',
      });
      let raceChecks = 0;
      await expect(
        retireStaleUnwrittenCuration(db, batch, async () => {
          if (++raceChecks === 2) throw new Error('owner revoked');
        }),
      ).rejects.toThrow('owner revoked');
      expect((await repo.findOneByOrFail({ id })).state).toBe('unknown');
      const recovery = new HistoryRecoveryService(
        db,
        {
          principal: async () => principal,
          setting: async () => db.getRepository(HistorySettingEntity).findOneByOrFail({ id: setting.id }),
        } as any,
        {
          callTool: async () => {
            throw new Error('Must not call a provider');
          },
        } as any,
      );
      expect(await recovery.retry(id)).toEqual({ projectId: undefined, reconciled: true });
      const retired = await repo.findOneByOrFail({ id });
      expect(retired.state).toBe('cancelled');
      expect(retired.authority).toEqual(authority);
      expect(retired.attempts).toBe(1);
      expect(retired.sources).toEqual([oldReference]);
      expect(retired.errorCode).toBe('CURATION_POLICY_REVOKED_RESULTS_PRESERVED');
      expect(await db.getRepository(ChronicleEntity).findOneBy({ id: publication.id })).not.toBeNull();
      expect(await retireStaleUnwrittenCuration(db, batch, owner)).toBe(false);
      expect(checks).toBeGreaterThan(0);
      // Retired evidence is not a new automatic source; existing queued work can
      // now acquire the store without changing the original batch or source.
      expect(await pendingCurationSources(db, setting, setting, 'chronicle')).toEqual([]);
      expect((await queue.claim(freshBatch.id, principal))?.state).toBe('running');
      expect((await db.getRepository(HistorySourceEntity).findOneByOrFail({ id: oldSource.id })).state).toBe('available');

      // Project policy did not change, but the owner's capture policy did.
      const projectId = randomUUID();
      const projectBatchId = randomUUID();
      const projectTaskId = randomUUID();
      await harness.seedSetting({
        principalId: principal,
        scopeType: 'project',
        scopeId: projectId,
        deviceId: setting.deviceId,
        version: 1,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        enabledAfter: new Date(),
      });
      const projectAuthority = { ...authority, batchId: projectBatchId, target: { type: 'project' as const, id: projectId }, capturePolicyVersion: 1 };
      const projectBatch = await repo.save(
        repo.create({
          id: projectBatchId,
          batchKey: projectBatchId,
          purpose: 'chronicle',
          authority: projectAuthority,
          sources: [{ id: randomUUID(), kind: 'computer-history', hash: 'a'.repeat(64), localDate: '2026-09-07', observedAt: new Date().toISOString() }],
          state: 'unknown',
          attempts: 1,
        }),
      );
      await db.query('INSERT INTO task_entity VALUES (?, ?, NULL, ?, ?, ?)', [
        projectTaskId,
        'cancelled',
        randomUUID(),
        principal,
        JSON.stringify({ curation: projectAuthority }),
      ]);
      expect(await retireStaleUnwrittenCuration(db, projectBatch, owner)).toBe(false);
      await db.query('UPDATE task_entity SET projectId = ? WHERE id = ?', [projectId, projectTaskId]);
      let projectAccess = true;
      const projectRecovery = new HistoryRecoveryService(
        db,
        {
          principal: async () => principal,
          setting: async (scope?: string) => db.getRepository(HistorySettingEntity).findOneByOrFail({ scopeId: scope ?? principal }),
          assertProject: async (scope: string, user: string) => {
            expect(scope).toBe(projectId);
            expect(user).toBe(principal);
            if (!projectAccess) throw new Error('Project access revoked');
            return { localFolderPath: '/synthetic/project' };
          },
        } as any,
        {
          callTool: async () => {
            throw new Error('Must not call a provider');
          },
        } as any,
      );
      projectAccess = false;
      await expect(projectRecovery.retry(projectBatchId)).rejects.toThrow('Project access revoked');
      expect((await repo.findOneByOrFail({ id: projectBatchId })).state).toBe('unknown');
      projectAccess = true;
      expect(await projectRecovery.retry(projectBatchId)).toEqual({ projectId, reconciled: true });
      const retiredProject = await repo.findOneByOrFail({ id: projectBatchId });
      expect(retiredProject.errorCode).toBe('CURATION_POLICY_REVOKED');
      expect(retiredProject.authority).toEqual(projectAuthority);
      expect(retiredProject.sources).toEqual(projectBatch.sources);
    } finally {
      await harness.close();
    }
  });
});

describe('history-reauthorization', () => {
  it('requires an unambiguous current project rule before reauthorizing capture evidence', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const deviceId = randomUUID();
      const projectId = randomUUID();
      const batchId = randomUUID();
      const settings = db.getRepository(HistorySettingEntity);
      const personal = await harness.seedSetting({
        principalId,
        scopeType: 'user',
        scopeId: principalId,
        deviceId,
        version: 2,
        chroniclesEnabled: false,
        policy: HistoryPolicySchema.parse({ enabled: true }),
        rules: [],
        enabledAfter: new Date(0),
      });
      const project = await harness.seedSetting({
        principalId,
        scopeType: 'project',
        scopeId: projectId,
        deviceId: randomUUID(),
        version: 2,
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        enabledAfter: new Date(0),
      });
      const source = await harness.seedSource({
        principalId,
        projectId,
        deviceId,
        sourceKey: randomUUID(),
        kind: 'computer-history',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'fixture',
        state: 'available',
        byteSize: 0,
      });
      const batches = db.getRepository(CurationBatchEntity);
      await batches.save({
        id: batchId,
        batchKey: batchId,
        purpose: 'chronicle',
        state: 'failed',
        attempts: 0,
        errorCode: 'CURATION_POLICY_REAUTHORIZATION_REQUIRED',
        authority: { principalId, deviceId, target: { type: 'project', id: projectId }, batchId, policyVersion: 1, capturePolicyVersion: 1 },
        sources: [{ id: source.id, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      });
      const service = new HistoryRecoveryService(
        db,
        {
          principal: async () => principalId,
          setting: async (id?: string) => (id ? project : personal),
          assertProject: async (id: string, owner: string) => {
            expect(id).toBe(projectId);
            expect(owner).toBe(principalId);
            return { id };
          },
          readSource: async () => ({ source, content: { appId: 'fixture-editor' } }),
        } as any,
        {} as any,
      );
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Project attribution revoked');
      const rule = { kind: 'app' as const, value: 'fixture-editor', projectId, authorized: true as const };
      personal.rules = [rule, { ...rule, projectId: randomUUID() }];
      await settings.save(personal);
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Project attribution revoked');
      expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('failed');
      personal.rules = [rule];
      await settings.save(personal);
      expect(await service.reauthorizeUnstarted(batchId)).toEqual({ projectId });
      expect((await batches.findOneByOrFail({ id: batchId })).authority.target).toEqual({ type: 'project', id: projectId });
    } finally {
      await harness.close();
    }
  });

  it('explicitly reauthorizes only unstarted batches with current available evidence and records the old envelope', async () => {
    const harness = await createHistoryHarness({ includeCaptureStatusTable: false });
    try {
      const db = harness.dataSource;
      const principalId = harness.getPrincipal();
      const deviceId = randomUUID();
      const batchId = randomUUID();
      const setting = await harness.seedSetting({
        principalId,
        scopeType: 'user',
        scopeId: principalId,
        deviceId,
        version: 2,
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        enabledAfter: new Date(0),
      });
      const sources = db.getRepository(HistorySourceEntity);
      const batches = db.getRepository(CurationBatchEntity);
      const source = await harness.seedSource({
        principalId,
        deviceId,
        sourceKey: randomUUID(),
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-09-07',
        textPath: 'fixture',
        state: 'available',
        byteSize: 0,
      });
      const authority = { principalId, target: { type: 'user' as const, id: principalId }, batchId, policyVersion: 1 };
      await batches.save({
        id: batchId,
        batchKey: batchId,
        authority,
        purpose: 'chronicle',
        sources: [{ id: source.id, kind: 'conversation', hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
        state: 'failed',
        attempts: 0,
        errorCode: 'CURATION_POLICY_REAUTHORIZATION_REQUIRED',
      });
      let activePrincipal = principalId;
      let afterRead: (() => Promise<void>) | undefined;
      const service = new HistoryRecoveryService(
        db,
        {
          principal: async () => activePrincipal,
          setting: async () => setting,
          readSource: async (id: string) => {
            const found = await sources.findOneByOrFail({ id });
            const callback = afterRead;
            afterRead = undefined;
            await callback?.();
            return { source: found, content: null };
          },
        } as any,
        {} as any,
      );
      activePrincipal = randomUUID();
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('not found');
      activePrincipal = principalId;
      await sources.update(source.id, { state: 'expired' });
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('no longer available');
      await sources.update(source.id, { state: 'available' });
      await batches.update(batchId, { attempts: 1 });
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Only unstarted');
      await batches.update(batchId, { attempts: 0 });
      afterRead = async () => {
        await db.getRepository(HistorySettingEntity).update(setting.id, { version: 3 });
      };
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Policy changed during');
      expect((await batches.findOneByOrFail({ id: batchId })).authority).toEqual(authority);
      await db.getRepository(HistorySettingEntity).update(setting.id, { version: 2 });
      afterRead = async () => {
        await sources.update(source.id, { state: 'deleted' });
      };
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('evidence changed during');
      await sources.update(source.id, { state: 'available' });
      const publications = db.getRepository(ChronicleEntity);
      const publication = await publications.save({
        scopeType: 'user' as any,
        scopeId: principalId,
        localDate: source.localDate,
        revision: 1,
        summary: 'Existing result',
        sources: [],
        batchId,
        taskId: randomUUID(),
        agencyVersion: 'fixture',
        promptVersion: 'fixture',
      });
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Existing results require reconciliation');
      expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('failed');
      await publications.delete(publication.id);
      const writes = db.getRepository(MemoryCurationWriteEntity);
      const write = await writes.save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: 'operational',
        scopeType: 'user',
        scopeId: principalId,
        batchId,
        operation: 'memory_write_page',
        requestHash: 'fixture',
        operationKey: randomUUID(),
        request: { path: 'fixture', body: 'Existing result' },
        sourceIds: [source.id],
        status: 'unknown',
      });
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Existing results require reconciliation');
      await writes.delete(write.id);
      const concurrent = await Promise.allSettled([service.reauthorizeUnstarted(batchId), service.reauthorizeUnstarted(batchId)]);
      expect(concurrent.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(concurrent.filter((result) => result.status === 'rejected')).toHaveLength(1);
      const updated = await batches.findOneByOrFail({ id: batchId });
      expect(updated.state).toBe('pending');
      expect(updated.attempts).toBe(0);
      expect(updated.authority.policyVersion).toBe(2);
      expect(updated.authority.target).toEqual(authority.target);
      const [audit] = await db.query('SELECT * FROM history_batch_reauthorization');
      expect(JSON.parse(audit.previousAuthority)).toEqual(authority);
      expect(JSON.parse(audit.nextAuthority)).toEqual(updated.authority);
      expect(await db.query('SELECT * FROM history_batch_reauthorization')).toHaveLength(1);
      await expect(service.reauthorizeUnstarted(batchId)).rejects.toThrow('Only unstarted');
    } finally {
      await harness.close();
    }
  });
});

describe('history-read-budget', () => {
  it('persists aggregate read budgets across restart and serializes concurrent reservations', async () => {
    const workspace = createTempWorkspace('lilka-history-budget-');
    const open = () => new DataSource({ type: 'sqlite', database: workspace.path('test.db') }).initialize();
    let db = await open();
    const limits = { calls: 2, textCharacters: 20, imageBytes: 10 };
    try {
      await reserveCurationRead(db, 'task-a', 10, 5, limits);
      await db.destroy();
      db = await open();
      const attempts = await Promise.allSettled(Array.from({ length: 3 }, () => reserveCurationRead(db, 'task-a', 10, 5, limits)));
      expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(await db.query('SELECT calls, textCharacters, imageBytes FROM history_curation_read_budget WHERE taskId = ?', ['task-a'])).toEqual([
        { calls: 2, textCharacters: 20, imageBytes: 10 },
      ]);
      await expect(reserveCurationRead(db, 'task-b', 21, 0, limits)).rejects.toThrow('exhausted');
      await expect(reserveCurationRead(db, 'task-b', 0, 11, limits)).rejects.toThrow('exhausted');
      await reserveCurationRead(db, 'task-b', 20, 10, limits);
      await expect(reserveCurationRead(db, 'task-b', -1, 0, limits)).rejects.toThrow('Invalid');
    } finally {
      if (db.isInitialized) await db.destroy();
      workspace.cleanup();
    }
  });
});
