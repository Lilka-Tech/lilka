import { expect, it, mock } from 'bun:test';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';

type AppendCall = [projectId: string, event: { type: string; payload: Record<string, unknown> } & Record<string, unknown>];

function fixture(options?: {
  sharingEnabled?: boolean;
  configured?: boolean;
  state?: string;
  comments?: unknown[];
  traceEvents?: unknown[];
  trace?: unknown | null;
}) {
  const append = mock(async () => {});
  const getOrCreateHarnessRef = mock(async (_project: string, type: string, id: string) => `${type}:${id}`);
  const status = mock(async () => ({
    configured: options?.configured ?? true,
    state: options?.state ?? 'dirty',
    sharingEnabled: options?.sharingEnabled ?? true,
  }));
  const commentRepo = options?.comments ? ({ find: mock(async () => options.comments) } as never) : undefined;
  const traceEventRepo = options?.traceEvents ? ({ find: mock(async () => options.traceEvents) } as never) : undefined;
  const traceRepo = options?.trace !== undefined ? ({ findOne: mock(async () => options.trace) } as never) : undefined;
  const service = new HarnessCheckpointService(
    { status, append } as never,
    { getOrCreateHarnessRef } as never,
    { warn: mock() } as never,
    commentRepo,
    traceEventRepo,
    traceRepo,
  );
  return { service, append, getOrCreateHarnessRef, status };
}

function eventsOfType(append: ReturnType<typeof mock>, type: string) {
  return (append.mock.calls as AppendCall[]).map((call) => call[1]).filter((event) => event.type === type);
}

const TASK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TRACE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function baseTask(overrides?: Record<string, unknown>) {
  return {
    id: TASK_ID,
    projectId: 'project',
    debugTraceId: null,
    type: 'agency',
    status: 'completed',
    input: 'unchanged input',
    output: 'unchanged output',
    createdAt: new Date('2026-09-06T00:00:00Z'),
    updatedAt: new Date('2026-09-06T00:01:00Z'),
    ...overrides,
  } as never;
}

it('journals task completion with task and trace identities, never tool identities', async () => {
  const { service, append, getOrCreateHarnessRef } = fixture({ trace: null });
  await service.taskCompleted(baseTask({ debugTraceId: TRACE_ID }));
  expect(getOrCreateHarnessRef).toHaveBeenCalledWith('project', 'task', TASK_ID);
  expect(getOrCreateHarnessRef).toHaveBeenCalledWith('project', 'trace', TRACE_ID);
  const [taskEvent] = eventsOfType(append, 'task');
  expect(taskEvent.entityRef).toBe(`task:${TASK_ID}`);
  expect(taskEvent.payload.traceRef).toBe(`trace:${TRACE_ID}`);
  expect(taskEvent.payload.output).toBe('unchanged output');
});

it('journals every task comment as a sanitized task-comment event anchored to the task', async () => {
  const { service, append, getOrCreateHarnessRef } = fixture({
    comments: [
      {
        id: 'comment-1',
        taskId: TASK_ID,
        stepId: 'step-1',
        attempt: 1,
        authorType: 'agent',
        authorName: 'Reviewer',
        body: 'Looks good. api_key=SHOULD_BE_REDACTED tail',
        evidence: [{ kind: 'message', ref: 'message:m1', label: 'evidence' }],
        executionScope: null,
        createdAt: new Date('2026-09-06T00:00:30Z'),
      },
    ],
  });
  await service.taskCompleted(baseTask());
  const [comment] = eventsOfType(append, 'task-comment');
  expect(comment).toBeDefined();
  expect(comment.payload.ref).toBe('task-comment:comment-1');
  expect(comment.payload.taskRef).toBe(`task:${TASK_ID}`);
  expect(comment.payload.stepRef).toBe('step:step-1');
  expect(comment.payload.authorType).toBe('agent');
  // Secret material in the body is redacted before it reaches the journal.
  expect(comment.payload.body).not.toContain('SHOULD_BE_REDACTED');
  expect(comment.payload.evidence).toEqual([{ kind: 'message', ref: 'message:m1', label: 'evidence' }]);
  expect(getOrCreateHarnessRef).toHaveBeenCalledWith('project', 'task-comment', 'comment-1');
});

it('journals a dedicated trace event whose content preserves handoffs (send_task) in order', async () => {
  const { service, append } = fixture({
    trace: { id: TRACE_ID, status: 'completed', createdAt: new Date('2026-09-06T00:00:00Z'), completedAt: new Date('2026-09-06T00:01:00Z') },
    traceEvents: [
      { sequence: 1, type: 'tool.call', status: 'ok', toolCallId: 'c1', occurredAt: new Date('2026-09-06T00:00:10Z'), payload: { toolName: 'read' } },
      {
        sequence: 2,
        type: 'tool.call',
        status: 'ok',
        toolCallId: 'handoff-1',
        occurredAt: new Date('2026-09-06T00:00:20Z'),
        payload: { toolName: 'send_task', target: 'Finalizado', note: 'auth Bearer abcdef0123456789ABCDEF' },
      },
    ],
  });
  await service.taskCompleted(baseTask({ debugTraceId: TRACE_ID }));
  const [trace] = eventsOfType(append, 'trace');
  expect(trace).toBeDefined();
  expect(trace.payload.ref).toBe(`trace:${TRACE_ID}`);
  expect(trace.payload.taskRef).toBe(`task:${TASK_ID}`);
  const content = trace.payload.content as Array<Record<string, unknown>>;
  expect(content).toHaveLength(2);
  // Handoff (send_task) is preserved as an ordinary ordered trace event.
  const handoff = content[1].payload as Record<string, unknown>;
  expect(handoff.toolName).toBe('send_task');
  expect(handoff.target).toBe('Finalizado');
  // Secret-looking values inside the payload are redacted before journaling.
  expect(JSON.stringify(content)).not.toContain('abcdef0123456789ABCDEF');
});

it('replaces oversized trace content with a sentinel instead of dropping the trace', async () => {
  const big = 'x'.repeat(4096);
  const many = Array.from({ length: 200 }, (_value, index) => ({
    sequence: index + 1,
    type: 'tool.call',
    status: 'ok',
    toolCallId: `c${index}`,
    occurredAt: new Date('2026-09-06T00:00:10Z'),
    payload: { blob: big },
  }));
  const { service, append } = fixture({
    trace: { id: TRACE_ID, status: 'completed', createdAt: new Date(), completedAt: new Date() },
    traceEvents: many,
  });
  await service.taskCompleted(baseTask({ debugTraceId: TRACE_ID }));
  const [trace] = eventsOfType(append, 'trace');
  const content = trace.payload.content as Array<Record<string, unknown>>;
  // Oversized content collapses to a single explicit sentinel, never a partial transcript.
  expect(content).toHaveLength(1);
  expect(content[0].type).toBe('trace-content-omitted');
  expect(content[0].originalEventCount).toBe(200);
});

it('does not journal task, comment or trace events when sharing is disabled', async () => {
  const { service, append } = fixture({
    sharingEnabled: false,
    comments: [{ id: 'comment-1', taskId: TASK_ID, authorType: 'agent', body: 'x', evidence: null, executionScope: null, createdAt: new Date() }],
    traceEvents: [{ sequence: 1, type: 'tool.call', occurredAt: new Date(), payload: {} }],
    trace: { id: TRACE_ID, status: 'completed', createdAt: new Date(), completedAt: new Date() },
  });
  await service.taskCompleted(baseTask({ debugTraceId: TRACE_ID }));
  expect(append.mock.calls).toHaveLength(0);
});

it('journals a conversation as a complete snapshot with all messages and their tool activity', async () => {
  const { service, append } = fixture();
  const conversationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  await service.conversationCompleted({
    projectId: 'project',
    conversationId,
    title: 'Portable conversation',
    kind: 'agent',
    surface: 'chat',
    targetRef: 'agent:1',
    targetName: 'Agent',
    pinned: false,
    messages: [
      { id: 'm1', role: 'user', content: 'run the tool', input: 'run the tool', output: null, streamParts: null, createdAt: new Date('2026-09-06T00:00:00Z') },
      {
        id: 'm2',
        role: 'assistant',
        content: 'done',
        input: null,
        output: 'done',
        streamParts: [
          { type: 'tool-call', toolCallId: 't1', toolName: 'shell', input: { command: 'ls' } },
          { type: 'tool-result', toolCallId: 't1', output: { stdout: 'file.txt' } },
        ],
        createdAt: new Date('2026-09-06T00:01:00Z'),
      },
    ],
  } as never);
  const event = (append.mock.calls[0] as AppendCall)[1];
  expect(event.type).toBe('conversation');
  expect(event.payload.patch).toBeUndefined();
  expect(event.payload.ref).toBe(`conversation:${conversationId}`);
  expect((event.payload.messages as unknown[]).length).toBe(2);
  const toolParts = (event.payload.messages as Array<{ streamParts: Array<{ type: string; toolName?: string }> }>)[1].streamParts;
  expect(toolParts.map((part) => part.type)).toEqual(['tool-call', 'tool-result']);
  expect(toolParts[0].toolName).toBe('shell');
  const first = (append.mock.calls[0] as AppendCall)[1].id;
  await service.conversationCompleted({
    projectId: 'project',
    conversationId,
    title: 'Portable conversation',
    kind: 'agent',
    surface: 'chat',
    messages: [],
  } as never);
  expect((append.mock.calls[1] as AppendCall)[1].id).toBe(first);
});

it('does not journal a conversation when sharing is disabled', async () => {
  const { service, append } = fixture({ sharingEnabled: false });
  await service.conversationCompleted({
    projectId: 'project',
    conversationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    title: 'Portable conversation',
    kind: 'agent',
    surface: 'chat',
    messages: [],
  } as never);
  expect(append.mock.calls).toHaveLength(0);
});

const IMPROVEMENT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const AGENT_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function baseImprovement(overrides?: Record<string, unknown>) {
  return {
    id: IMPROVEMENT_ID,
    projectId: 'project',
    targetType: 'agent_prompt',
    targetId: AGENT_ID,
    title: 'Tighten the review prompt',
    rationale: 'Reviewer missed edge cases',
    proposedChange: { systemPromptDelta: 'Always check auth boundaries' },
    validationPlan: 'Run the suite',
    riskAssessment: 'low',
    status: 'applied',
    createdAt: new Date('2026-09-06T00:00:00Z'),
    updatedAt: new Date('2026-09-06T00:02:00Z'),
    ...overrides,
  } as never;
}

it('journals an applied improvement with a resolved target ref and sanitized fields', async () => {
  const { service, append, getOrCreateHarnessRef } = fixture();
  await service.evalProposalCompleted(baseImprovement());
  const [improvement] = eventsOfType(append, 'eval-proposal');
  expect(improvement).toBeDefined();
  expect(improvement.checkpoint).toBe('completed');
  expect(improvement.payload.ref).toBe(`eval-proposal:${IMPROVEMENT_ID}`);
  expect(improvement.payload.targetType).toBe('agent_prompt');
  // agent_prompt targets resolve to an `agent` ref.
  expect(improvement.payload.targetRef).toBe(`agent:${AGENT_ID}`);
  expect(getOrCreateHarnessRef).toHaveBeenCalledWith('project', 'agent', AGENT_ID);
  expect(improvement.payload.status).toBe('applied');
});

it('marks a rejected improvement checkpoint as cancelled', async () => {
  const { service, append } = fixture();
  await service.evalProposalCompleted(baseImprovement({ status: 'rejected' }));
  const [improvement] = eventsOfType(append, 'eval-proposal');
  expect(improvement.checkpoint).toBe('cancelled');
});

it('does not journal an improvement when sharing is disabled', async () => {
  const { service, append } = fixture({ sharingEnabled: false });
  await service.evalProposalCompleted(baseImprovement());
  expect(append.mock.calls).toHaveLength(0);
});

it('does not invoke the lazy conversation history loader when sharing is disabled', async () => {
  const { service, append } = fixture({ sharingEnabled: false });
  let reads = 0;
  await service.conversationCompleted({
    projectId: 'project',
    conversationId: 'conversation',
    title: 'private',
    kind: 'agent',
    surface: 'chat',
    withMessages: async () => {
      reads++;
      throw new Error('must not hydrate');
    },
  });
  expect(reads).toBe(0);
  expect(append.mock.calls).toHaveLength(0);
});
it('does not publish an incomplete snapshot when the lazy history loader rejects capacity', async () => {
  const { service, append } = fixture();
  let reads = 0;
  await service.conversationCompleted({
    projectId: 'project',
    conversationId: 'conversation',
    title: 'private',
    kind: 'agent',
    surface: 'chat',
    withMessages: async () => {
      reads++;
      throw new Error('CONTEXT_SOURCE_CAPACITY');
    },
  });
  expect(reads).toBe(1);
  expect(append.mock.calls).toHaveLength(0);
});
