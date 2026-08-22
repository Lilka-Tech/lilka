import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ContextSnapshotEntity } from '@/server/lilka/execution-traces/domain/entities/context-snapshot.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { StepRepositoryAdapter } from '@/server/lilka/steps/outbound/adapters/step.repository.adapter';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { AGENCY_FINAL_STEP_ORDER } from '@/server/shared/constants/agency-final-step.constants';

const directories: string[] = [];
afterEach(async () => Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))));

const ids = {
  agency: '00000000-0000-4000-8000-000000000001',
  canonical: '00000000-0000-4000-8000-000000000101',
  duplicate: '00000000-0000-4000-8000-000000000102',
  work: '00000000-0000-4000-8000-000000000103',
};

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), 'lilka-terminal-convergence-'));
  directories.push(directory);
  const dataSource = new DataSource({
    type: 'sqlite',
    database: path.join(directory, 'lilka.db'),
    entities: [path.join(process.cwd(), 'src/server/lilka/**/*.entity.ts')],
    synchronize: true,
  });
  await dataSource.initialize();
  await dataSource.getRepository(AgencyEntity).save({ id: ids.agency, name: 'Legacy', description: 'Legacy agency' });
  const steps = dataSource.getRepository(StepEntity);
  // Repository order differs from lexical canonical order: the duplicate has the lower workflow order.
  await steps.save({ id: ids.work, agencyId: ids.agency, name: 'Work', stepKind: 'normal', order: 0, allowedNextStepIds: [] });
  await steps.save([
    { id: ids.duplicate, agencyId: ids.agency, name: 'Finalizado', stepKind: 'final', order: 1, parentId: ids.work, allowedNextStepIds: [] },
    { id: ids.canonical, agencyId: ids.agency, name: 'Finalizado', stepKind: 'normal', order: 99, parentId: ids.work, allowedNextStepIds: [] },
  ]);
  await steps.update(ids.work, { allowedNextStepIds: [ids.duplicate] });
  const task = await dataSource.getRepository(TaskEntity).save({
    type: 'raw',
    status: 'completed',
    input: 'historical',
    agencyId: ids.agency,
    stepId: ids.duplicate,
    targetStepId: ids.duplicate,
    startStepId: ids.duplicate,
    completedStepIds: [ids.duplicate],
    stepExecutions: [{ stepId: ids.duplicate, status: 'completed', attempt: 1 }],
  });
  const message = await dataSource.getRepository(MessageEntity).save({ role: 'assistant', content: 'done', taskId: task.id, stepId: ids.duplicate });
  const trace = await dataSource.getRepository(ExecutionTraceEntity).save({
    projectId: 'project',
    taskId: task.id,
    taskStepId: ids.duplicate,
    metadata: { nested: { stepId: ids.duplicate } },
    status: 'completed',
    kind: 'task',
  });
  await dataSource.getRepository(TaskCommentEntity).save({ taskId: task.id, stepId: ids.duplicate, type: 'summary', authorType: 'system', body: 'kept' });
  await dataSource.getRepository(TraceEventEntity).save({
    traceId: trace.id,
    sequence: 1,
    type: 'step.completed',
    stepId: ids.duplicate,
    payload: { stepId: ids.duplicate, values: [ids.duplicate] },
    occurredAt: new Date(),
  });
  await dataSource.getRepository(ContextSnapshotEntity).save({
    traceId: trace.id,
    taskId: task.id,
    stepId: ids.duplicate,
    context: { messages: [{ stepId: ids.duplicate }] },
    byteLength: 1,
  });
  const modelCall = await dataSource.getRepository(ExecutionModelCallEntity).save({
    executionId: trace.id,
    idempotencyKey: 'call-1',
    stepId: ids.duplicate,
    preparedAt: new Date(),
    usage: { routedStepId: ids.duplicate },
  });
  const logger = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} } as never;
  const adapter = new StepRepositoryAdapter(logger, steps, dataSource);
  return {
    dataSource,
    service: new AgencyFinalStepService(logger, adapter),
    taskId: task.id,
    messageId: message.id,
    traceId: trace.id,
    modelCallId: modelCall.id,
  };
}

describe('AgencyFinalStepService SQLite convergence', () => {
  it('normalizes the deterministic canonical row and preserves every historical reference', async () => {
    const { dataSource, service, taskId, messageId, traceId, modelCallId } = await fixture();
    const result = await service.ensureTerminalSteps(ids.agency as never);
    expect(result.finalStep).toMatchObject({ id: ids.canonical, stepKind: 'final', order: AGENCY_FINAL_STEP_ORDER, parentId: null });
    expect(await dataSource.getRepository(StepEntity).findOneBy({ id: ids.duplicate as never })).toBeNull();
    expect(await dataSource.getRepository(StepEntity).findOneByOrFail({ id: ids.work as never })).toMatchObject({ allowedNextStepIds: [ids.canonical] });
    expect(await dataSource.getRepository(TaskEntity).findOneByOrFail({ id: taskId })).toMatchObject({
      stepId: ids.canonical,
      targetStepId: ids.canonical,
      startStepId: ids.canonical,
      completedStepIds: [ids.canonical],
      stepExecutions: [{ stepId: ids.canonical, status: 'completed', attempt: 1 }],
    });
    expect(await dataSource.getRepository(MessageEntity).findOneByOrFail({ id: messageId as never })).toMatchObject({ stepId: ids.canonical });
    expect(await dataSource.getRepository(TaskCommentEntity).findOneByOrFail({ taskId })).toMatchObject({ stepId: ids.canonical });
    expect(await dataSource.getRepository(TraceEventEntity).findOneByOrFail({ traceId })).toMatchObject({
      stepId: ids.canonical,
      payload: { stepId: ids.canonical, values: [ids.canonical] },
    });
    expect(await dataSource.getRepository(ContextSnapshotEntity).findOneByOrFail({ taskId })).toMatchObject({
      stepId: ids.canonical,
      context: { messages: [{ stepId: ids.canonical }] },
    });
    expect(await dataSource.getRepository(ExecutionModelCallEntity).findOneByOrFail({ id: modelCallId })).toMatchObject({
      stepId: ids.canonical,
      usage: { routedStepId: ids.canonical },
    });
    await dataSource.destroy();
  });

  it('rolls back normalization, reference rewrites, and deletion together', async () => {
    const { dataSource, service, taskId } = await fixture();
    await dataSource.query(`CREATE TRIGGER abort_task_remap BEFORE UPDATE ON task_entity BEGIN SELECT RAISE(ABORT, 'rollback proof'); END`);
    expect(service.ensureTerminalSteps(ids.agency as never)).rejects.toThrow('rollback proof');
    expect(await dataSource.getRepository(StepEntity).findOneByOrFail({ id: ids.canonical as never })).toMatchObject({
      stepKind: 'normal',
      order: 99,
      parentId: ids.work,
    });
    expect(await dataSource.getRepository(StepEntity).findOneBy({ id: ids.duplicate as never })).not.toBeNull();
    expect(await dataSource.getRepository(TaskEntity).findOneByOrFail({ id: taskId })).toMatchObject({ stepId: ids.duplicate });
    await dataSource.destroy();
  });
});
