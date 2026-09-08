import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskTerminalService } from '@/server/lilka/tasks/domain/services/task-terminal.service';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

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
    },
  });
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [mapping], synchronize: true }).initialize();
  try {
    await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
    const id = randomUUID(),
      principalId = randomUUID(),
      batchId = randomUUID();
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
