import { expect, test } from 'bun:test';
import { asSchema, jsonSchema } from 'ai';
import { validateSendTaskRoute } from '@/server/lilka/messages/domain/services/send-task-route-validation';
import {
  type ClosedWorkflowContext,
  closedWorkflowCandidates,
  closeWorkflowTool,
  resolveClosedWorkflow,
} from '@/server/lilka/messages/outbound/adapters/closed-workflow-tools';

function fixture(terminal = false) {
  let context: ClosedWorkflowContext = {
    completionMode: terminal ? 'task_terminal' : 'handoff',
    allowedNextStepIds: terminal ? ['final', 'failed'] : ['review', 'draft'],
    finalStepId: 'final',
    failStepId: 'failed',
    catalog: ['review', 'draft', 'final', 'failed'].map((id) => ({ id, name: id })),
  };
  const effects: unknown[] = [];
  const original = {
    inputSchema: jsonSchema({ type: 'object' }),
    async execute(input: any) {
      const result = validateSendTaskRoute({ ...context, ...input });
      if (result.success) effects.push(input);
      return result;
    },
  };
  let available = true;
  const prepare = () =>
    closeWorkflowTool({
      tool: original,
      goal: 'Exact current task input',
      context,
      refresh: async () => ({ context, tool: available ? original : undefined }),
    });
  return {
    prepare,
    context: () => context,
    effects,
    revoke: () => {
      available = false;
    },
    setContext: (value: ClosedWorkflowContext) => {
      context = value;
    },
  };
}
const execution = { toolCallId: 'transition', messages: [] };
test('CRU-09/24 runtime offers only legal finite transitions and retains the exact task instruction', async () => {
  const f = fixture();
  expect(closedWorkflowCandidates(f.context()).map((candidate) => candidate.targetStepId)).toEqual(['review', 'draft']);
  const tool = await f.prepare();
  if (!tool?.execute) throw new Error('Missing closed transition');
  const schema = await asSchema(tool.inputSchema).jsonSchema;
  expect(schema).toMatchObject({ properties: { instruction: { const: 'Exact current task input' }, targetStepId: { enum: ['review', 'draft'] } } });
  const decision = resolveClosedWorkflow({ kind: 'LOOPBACK', targetStepId: 'draft' }, { send_task: tool }, 'Exact current task input', f.context());
  expect(decision?.kind).toBe('tool');
  expect(await tool.execute(decision!.input, execution)).toEqual({ success: true, resolvedStepId: 'draft' });
  expect(f.effects).toEqual([{ instruction: 'Exact current task input', targetStepId: 'draft' }]);
});

test('CRU-09/24 terminal routes retain production validation and use their explicit outcome labels', async () => {
  const f = fixture(true);
  const tool = await f.prepare();
  if (!tool?.execute) throw new Error('Missing closed transition');
  const decision = resolveClosedWorkflow({ kind: 'DONE' }, { send_task: tool }, 'Exact current task input', f.context());
  expect(await tool.execute(decision!.input, execution)).toMatchObject({ success: true });
  expect(f.effects).toEqual([{ instruction: 'Exact current task input', targetStepId: 'final', label: 'concluído' }]);
});

test('CRU-09/13/24 a revoked transition or unavailable executor fails before any workflow effect', async () => {
  for (const mutation of ['route', 'executor'] as const) {
    const f = fixture();
    const tool = await f.prepare();
    if (!tool?.execute) throw new Error('Missing closed transition');
    if (mutation === 'route') f.setContext({ ...f.context(), allowedNextStepIds: ['draft'] });
    else f.revoke();
    await expect(tool.execute({ instruction: 'Exact current task input', targetStepId: 'review' }, execution)).rejects.toThrow(
      mutation === 'route' ? 'SEND_TASK_UNAUTHORIZED_TARGET' : 'transition_executor_unavailable',
    );
    expect(f.effects).toEqual([]);
  }
});

test('CRU-09/24 missing executors, open instructions and non-executable workflow actions remain unsupported', async () => {
  const f = fixture();
  const tool = await f.prepare();
  if (!tool?.execute) throw new Error('Missing closed transition');
  await expect(tool.execute({ instruction: 'Invent the next mission', targetStepId: 'review' }, execution)).rejects.toThrow('open_transition_instruction');
  expect(resolveClosedWorkflow({ kind: 'BACKOFF' }, { send_task: tool }, 'Exact current task input', f.context())).toBeUndefined();
  expect(
    resolveClosedWorkflow(
      { kind: 'CONTINUE', targetStepId: 'review' },
      { send_task: { execute: async () => ({ success: true }) } as never },
      'Exact current task input',
      f.context(),
    ),
  ).toBeUndefined();
  expect(
    await closeWorkflowTool({ tool: undefined, goal: 'Goal', context: f.context(), refresh: async () => ({ context: f.context(), tool: undefined }) }),
  ).toBeUndefined();
  expect(closedWorkflowCandidates({ ...f.context(), allowedNextStepIds: [] })).toEqual([]);
  expect(f.effects).toEqual([]);
});
