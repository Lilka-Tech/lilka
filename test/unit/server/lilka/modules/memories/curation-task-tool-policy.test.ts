import { expect, test } from 'bun:test';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';

test('resolves stage permissions from the persisted step and rejects foreign ownership', async () => {
  const binding = { stepId: 'step', agencyId: 'agency', stage: 'classify' };
  const task: any = { status: 'running', agencyId: 'agency', stepId: 'step', triggerExecution: { curation: { stageBindings: [binding] } } };
  let step: any = { agencyId: 'agency', curationStage: 'classify' };
  const policy = new CurationTaskToolPolicyService(
    { getRepository: (entity: unknown) => ({ findOneBy: async () => (entity === StepEntity ? step : task) }) } as any,
    { authorize: async () => ({ batch: { purpose: 'memory' } }) } as any,
    {} as any,
  );
  expect((await policy.allowedTools('task'))!.has('write_operational_memory')).toBe(false);
  await expect(policy.assertDispatch('task', 'write_operational_memory', 'step')).rejects.toThrow('not authorized');
  await policy.assertDispatch('task', 'read_curation_sources', 'step');
  await expect(policy.assertDispatch('task', 'read_curation_sources', 'stale-step')).rejects.toThrow('step changed');
  step.curationStage = 'operational';
  await expect(policy.allowedTools('task')).rejects.toThrow('changed after execution approval');
  // Simulate a separately approved execution, not an edit to the old authority.
  binding.stage = 'operational';
  expect((await policy.allowedTools('task'))!.has('write_operational_memory')).toBe(true);
  await policy.assertDispatch('task', 'write_operational_memory', 'step');
  step.curationStage = 'summary';
  binding.stage = 'summary';
  await expect(policy.assertDispatch('task', 'write_operational_memory', 'step')).rejects.toThrow('not authorized');
  step.curationStage = 'chronicle';
  binding.stage = 'chronicle';
  await expect(policy.allowedTools('task')).rejects.toThrow('purpose');
  step = { agencyId: 'foreign', curationStage: 'operational' };
  await expect(policy.allowedTools('task')).rejects.toThrow('ownership');
  step = null;
  await expect(policy.allowedTools('task')).rejects.toThrow('ownership');
});

test('uses persisted task type and authorizes each curation capability set', async () => {
  let task: any = null;
  let purpose = 'memory';
  let calls = 0;
  let revoked = false;
  const authorize = async () => {
    calls++;
    if (revoked) throw new Error('revoked');
    return { batch: { purpose } };
  };
  const policy = new CurationTaskToolPolicyService(
    { getRepository: () => ({ findOneBy: async () => task }) } as any,
    { authorize } as any,
    { authorizeTask: authorize } as any,
  );
  expect(await policy.allowedTools()).toBeNull();
  await expect(policy.allowedTools('missing')).rejects.toThrow('not found');
  task = { status: 'running', triggerExecution: null };
  expect(await policy.allowedTools('ordinary')).toBeNull();
  expect(calls).toBe(0);
  task.triggerExecution = { curation: {} };
  await expect(policy.allowedTools('task')).rejects.toThrow('approved stage snapshot');
  purpose = 'chronicle';
  await expect(policy.allowedTools('task')).rejects.toThrow('approved stage snapshot');
  task.triggerExecution.curation.reassessment = { writeId: 'fixture' };
  expect([...(await policy.allowedTools('task'))!].sort()).toEqual([
    'publish_reassessment_decision',
    'read_curation_sources',
    'read_reassessment_record',
    'read_trigger_source',
    'send_task',
  ]);
  expect(calls).toBe(3);
  revoked = true;
  await expect(policy.allowedTools('task')).rejects.toThrow('revoked');
  task.status = 'completed';
  await expect(policy.allowedTools('task')).rejects.toThrow('running task');
});
