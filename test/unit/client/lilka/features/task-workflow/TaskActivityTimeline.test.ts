import { describe, expect, test } from 'bun:test';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import {
  activityGroupSortTime,
  buildActivityGroups,
  buildInterleavedActivityTimeline,
  buildTimeline,
  eventLabel,
  expandMessageStreamToTimelineItems,
  expandResponsePartBatches,
  HIDDEN_TIMELINE_EVENT_TYPES,
  isAgentStep,
  mergeNarrativeParts,
  mergeTraceDetails,
  nestSubagencyActivityGroups,
  resolveEventSnapshot,
  resolveStreamToolJournalTiming,
  resolveTimelineRecord,
  toolEventCorrelationKey,
} from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline';

describe('TaskActivityTimeline', () => {
  test('recovers full tool payloads only from the matching message and keeps repeated call IDs isolated', () => {
    const input = { text: 'argument '.repeat(100) };
    const messages = ['message-a', 'message-b'].map((id, index) => ({
      id,
      role: 'assistant',
      streamParts: [
        { type: 'tool-call', toolCallId: 'same-id', toolName: `tool-${index}`, input },
        {
          type: 'tool-result',
          toolCallId: 'same-id',
          toolName: `tool-${index}`,
          output: index ? { error: 'Controlled failure' } : { text: 'FULL_OUTPUT_END' },
        },
      ],
    }));
    const batches = messages.map((message, index) => ({
      id: `batch-${index}`,
      modelCallId: `model-${index}`,
      messageId: message.id,
      partIndexStart: 0,
      partIndexEnd: 1,
      bodyState: 'available' as const,
      parts: [
        { partIndex: 0, type: 'tool-call', toolCallId: 'same-id', occurredAt: '2026-09-05T00:00:00Z', payload: { toolName: `tool-${index}`, input } },
        { partIndex: 1, type: 'tool-result', toolCallId: 'same-id', occurredAt: '2026-09-05T00:00:01Z', payload: { truncated: true } },
      ],
    }));
    const expanded = expandResponsePartBatches(batches, [], messages);
    expect(expanded.items).toHaveLength(2);
    const tools = expanded.items.map(
      (item) =>
        (item.content as { props: { parts: Array<{ toolCall: { name: string; input: string; out: string; startedAt: string; completedAt: string } }> } }).props
          .parts[0].toolCall,
    );
    expect(tools[0].name).toBe('tool-0');
    expect(tools[0].out).toContain('FULL_OUTPUT_END');
    expect(tools[1].name).toBe('tool-1');
    expect(tools[1].out).toContain('Controlled failure');
    expect(tools[1].out).not.toContain('FULL_OUTPUT_END');
    expect(JSON.parse(tools[0].input)).toEqual(input);
    expect(Date.parse(tools[0].completedAt) - Date.parse(tools[0].startedAt)).toBe(1000);
    expect(expanded.items[1].attention).toBe(true);
    expect(expanded.items[1].subtitle).toBe('failed');
  });

  test('keeps a denied tool visibly denied in the task timeline', () => {
    const expanded = expandMessageStreamToTimelineItems(
      {
        id: 'denied-message',
        role: 'assistant',
        createdAt: '2026-09-05T00:00:02Z',
        streamParts: [
          { type: 'tool-call', toolCallId: 'denied-call', toolName: 'write_file', input: { path: 'qa.txt' }, occurredAt: '2026-09-05T00:00:00Z' },
          {
            type: 'tool-result',
            toolCallId: 'denied-call',
            toolName: 'write_file',
            output: { type: 'tool-output-denied', error: 'User denied' },
            occurredAt: '2026-09-05T00:00:01Z',
          },
        ],
      },
      [],
      0,
    );
    const tool = expanded.items.find((item) => item.kind === 'tool')!;
    expect(tool.subtitle).toBe('denied');
    expect(tool.attention).toBe(true);
    expect(tool.awaitingConfirmation).toBe(false);
  });

  test('labels context compression as its own activity lifecycle', () => {
    expect(eventLabel('context.compaction.started')).toBe('Context compression started');
    expect(eventLabel('context.compaction.completed')).toBe('Context compression completed');
    expect(eventLabel('context.compaction.failed')).toBe('Context compression failed');
  });

  test('labels model decisions with a dedicated timeline label', () => {
    expect(eventLabel('model.decision')).toBe('Model decision');
    expect(HIDDEN_TIMELINE_EVENT_TYPES.has('message.persisted')).toBe(true);
    expect(HIDDEN_TIMELINE_EVENT_TYPES.has('message.accepted')).toBe(true);
    expect(HIDDEN_TIMELINE_EVENT_TYPES.has('model.decision')).toBe(false);
  });

  test('renders every System 1 model decision in order as its own timeline row', () => {
    const events = [0, 1, 2].map((index) => ({
      id: `decision-${index}`,
      sequence: index + 1,
      type: 'model.decision',
      modelCallId: 'call-1',
      occurredAt: new Date(1000 + index).toISOString(),
      payload: { index, request: { q: `question ${index}` }, response: { choice: `choice-${index}` } },
    }));

    const items = buildTimeline(events as never, [], []);
    const decisions = items.filter((item) => item.title === 'Model decision');
    expect(decisions).toHaveLength(3);
    expect(decisions.map((item) => item.kind)).toEqual(['model', 'model', 'model']);
    expect(decisions.map((item) => item.preview)).toEqual(['Chose: choice-0', 'Chose: choice-1', 'Chose: choice-2']);
    // Ordered by occurrence.
    expect(decisions.map((item) => item.id)).toEqual(['decision-0', 'decision-1', 'decision-2']);
  });

  test('surfaces a failed model decision as an attention row with the error preview', () => {
    const items = buildTimeline(
      [
        {
          id: 'decision-err',
          sequence: 1,
          type: 'model.decision',
          modelCallId: 'call-1',
          occurredAt: new Date(1000).toISOString(),
          payload: { index: 0, request: { q: 'question' }, error: 'transport failed' },
        },
      ] as never,
      [],
      [],
    );
    const decision = items.find((item) => item.title === 'Model decision')!;
    expect(decision.kind).toBe('error');
    expect(decision.attention).toBe(true);
    expect(decision.preview).toBe('Decision failed: transport failed');
  });

  test('drops message.persisted and message.accepted bookkeeping while keeping useful rows', () => {
    const events = [
      { id: 'accepted', sequence: 1, type: 'message.accepted', occurredAt: new Date(1000).toISOString(), payload: { role: 'user' } },
      { id: 'persisted', sequence: 2, type: 'message.persisted', occurredAt: new Date(1001).toISOString(), payload: { role: 'user' } },
      {
        id: 'decision',
        sequence: 3,
        type: 'model.decision',
        modelCallId: 'call-1',
        occurredAt: new Date(1002).toISOString(),
        payload: { index: 0, request: {}, response: { choice: 'respond' } },
      },
      { id: 'interrupted', sequence: 4, type: 'generation.interrupted', occurredAt: new Date(1003).toISOString(), payload: { message: 'boom' } },
    ];
    const items = buildTimeline(events as never, [], []);
    const titles = items.map((item) => item.title);
    expect(items.some((item) => item.id === 'accepted')).toBe(false);
    expect(items.some((item) => item.id === 'persisted')).toBe(false);
    expect(titles).toContain('Model decision');
    // The interrupted (error) event is never hidden.
    expect(items.some((item) => item.id === 'interrupted')).toBe(true);
  });

  test('does not emit a duplicate raw entity dump for an assistant message that was already expanded', () => {
    const assistant = {
      id: 'assistant-1',
      role: 'assistant',
      createdAt: new Date(2000).toISOString(),
      streamParts: [
        { type: 'text-delta', text: 'Final answer.' },
        { type: 'tool-call', toolCallId: 'tool-1', toolName: 'run_shell', input: { command: 'ls' } },
        { type: 'tool-result', toolCallId: 'tool-1', toolName: 'run_shell', output: 'ok' },
      ],
    };
    const user = { id: 'user-1', role: 'user', createdAt: new Date(1000).toISOString(), content: 'do the thing' };
    const items = buildTimeline([], [], [user, assistant] as never);

    // The assistant is expanded into response + tool rows, so no raw `message-assistant-1` dump.
    expect(items.some((item) => item.id === 'message-assistant-1')).toBe(false);
    expect(items.some((item) => item.isResponse && item.title === 'Response')).toBe(true);
    expect(items.some((item) => item.kind === 'tool')).toBe(true);
    // The user prompt is not agent activity — it is already visible in the conversation —
    // so it is omitted from the Activity timeline.
    expect(items.some((item) => item.id === 'message-user-1')).toBe(false);
  });

  test('hides no-value hook lifecycle pairs and model dispatch markers, keeps meaningful hooks', () => {
    const events = [
      { id: 'h1', sequence: 1, type: 'hook.action.started', occurredAt: new Date(1000).toISOString(), payload: { actionPath: ['a'] } },
      { id: 'h2', sequence: 2, type: 'hook.action.completed', occurredAt: new Date(1001).toISOString(), payload: { actionPath: ['a'] } },
      { id: 'req', sequence: 3, type: 'model.request.sent', occurredAt: new Date(1002).toISOString(), payload: {} },
      { id: 'graph', sequence: 4, type: 'system-one.graph.started', occurredAt: new Date(1003).toISOString(), payload: {} },
      { id: 'h3', sequence: 5, type: 'hook.action.completed', occurredAt: new Date(1004).toISOString(), payload: { summary: 'Injected project memory' } },
    ];
    const items = buildTimeline(events as never, [], []);
    // No-payload hook pair, dispatch marker, and the internal graph marker are all hidden.
    expect(items.some((item) => item.id === 'h1')).toBe(false);
    expect(items.some((item) => item.id === 'h2')).toBe(false);
    expect(items.some((item) => item.id === 'req')).toBe(false);
    expect(items.some((item) => item.id === 'graph')).toBe(false);
    // A hook that carries a real summary is kept.
    expect(items.some((item) => item.id === 'h3')).toBe(true);
  });

  test('merges narrative blocks split by persisted tool calls into one response', () => {
    const parts: AgentMsgPart[] = [
      { type: 'text', text: 'Primeiro parágrafo.' },
      { type: 'tool-call', toolCall: { name: 'run_shell', input: '{}' } },
      { type: 'text', text: '\nSegundo parágrafo.' },
      { type: 'text', text: '\n\nTerceiro parágrafo.' },
    ];

    expect(mergeNarrativeParts(parts)).toEqual([{ type: 'text', text: 'Primeiro parágrafo.\n\nSegundo parágrafo.\n\nTerceiro parágrafo.' }]);
  });

  test('keeps reasoning separate from the final response', () => {
    const parts: AgentMsgPart[] = [
      { type: 'reasoning', text: 'Análise.' },
      { type: 'text', text: 'Resposta.' },
    ];

    expect(mergeNarrativeParts(parts)).toEqual(parts);
  });

  test('recovers a legacy tool call id from its source reference', () => {
    expect(
      toolEventCorrelationKey({
        toolCallId: null,
        sourceReference: 'stream:tool-result:sQwAqSqbfhjLj384FuxnZ99tiybOQs8e',
        payload: { toolName: 'run_shell' },
      }),
    ).toBe('sQwAqSqbfhjLj384FuxnZ99tiybOQs8e');
  });

  test('correlates a prepared model request with the complete context snapshot', () => {
    const event = {
      id: 'prepared-event',
      sequence: 4,
      type: 'model.request.prepared',
      modelCallId: 'model-call-1',
      occurredAt: '2026-09-01T21:39:28.139Z',
    };
    const snapshot = {
      id: 'snapshot-1',
      modelCallId: 'model-call-1',
      requestPreparedEventId: 'prepared-event',
      transportCaptureLevel: 'logical_only' as const,
      context: { systemPrompt: 'instruções', messages: [{ role: 'user', content: 'teste' }] },
      createdAt: '2026-09-01T21:39:28.138Z',
    };

    expect(resolveEventSnapshot(event, [snapshot])).toEqual(snapshot);
  });

  test('merges every journal from the task in chronological order', () => {
    const result = mergeTraceDetails([
      {
        events: [{ id: 'new', sequence: 1, type: 'task.started', occurredAt: '2026-09-01T21:39:28.088Z' }],
        snapshots: [],
      },
      {
        events: [{ id: 'old', sequence: 6, type: 'execution.abandoned', occurredAt: '2026-09-01T21:39:28.079Z' }],
        snapshots: [{ id: 'old-snapshot', context: {}, createdAt: '2026-09-01T21:38:23.450Z' }],
      },
    ]);

    expect(result.events.map((event) => event.id)).toEqual(['old', 'new']);
    expect(result.snapshots.map((snapshot) => snapshot.id)).toEqual(['old-snapshot']);
    expect(result.responsePartBatches).toEqual([]);
  });

  test('expands response part batches in stream order', () => {
    const events = [
      {
        id: 'model-request',
        sequence: 1,
        type: 'model.request',
        modelCallId: 'call-1',
        stepId: 'executor',
        occurredAt: '2026-09-02T20:20:13.000Z',
      },
      {
        id: 'tool-started',
        sequence: 2,
        type: 'tool.call.started',
        modelCallId: 'call-1',
        toolCallId: 'tool-1',
        stepId: 'executor',
        occurredAt: '2026-09-02T20:20:15.000Z',
        payload: { toolName: 'post_task_comment' },
      },
    ];
    const batches = [
      {
        id: 'batch-1',
        modelCallId: 'call-1',
        messageId: 'message-1',
        partIndexStart: 0,
        partIndexEnd: 4,
        bodyState: 'available' as const,
        parts: [
          { partIndex: 0, type: 'reasoning-delta', occurredAt: '2026-09-02T20:20:14.000Z', payload: { text: 'Pensando.' } },
          {
            partIndex: 1,
            type: 'tool-call',
            occurredAt: '2026-09-02T20:20:15.000Z',
            payload: { toolName: 'post_task_comment', input: '{}' },
            toolCallId: 'tool-1',
          },
          {
            partIndex: 2,
            type: 'tool-result',
            occurredAt: '2026-09-02T20:20:16.000Z',
            payload: { toolName: 'post_task_comment', output: 'ok' },
            toolCallId: 'tool-1',
          },
          { partIndex: 3, type: 'reasoning-delta', occurredAt: '2026-09-02T20:20:17.000Z', payload: { text: 'Mais raciocínio.' } },
          { partIndex: 4, type: 'text-delta', occurredAt: '2026-09-02T20:20:20.000Z', payload: { text: 'Resposta final.' } },
        ],
      },
    ];

    const expanded = expandResponsePartBatches(batches, events);
    expect(expanded.coveredMessageIds).toEqual(new Set(['message-1']));
    expect(expanded.coveredToolCallIds).toEqual(new Set(['tool-1']));
    expect(expanded.items.map((item) => item.title)).toEqual(['Reasoning', 'post_task_comment', 'Reasoning', 'Response']);
    expect(expanded.items.map((item) => item.occurredAt.toISOString())).toEqual([
      '2026-09-02T20:20:14.000Z',
      '2026-09-02T20:20:15.000Z',
      '2026-09-02T20:20:17.000Z',
      '2026-09-02T20:20:20.000Z',
    ]);
  });

  test('resolves stepId for batch items from legacy payload-only model events', () => {
    const events = [
      {
        id: 'model-request',
        sequence: 1,
        type: 'model.request',
        modelCallId: 'call-1',
        occurredAt: '2026-09-02T20:20:13.000Z',
        payload: { stepId: 'executor' },
      },
    ];
    const batches = [
      {
        id: 'batch-1',
        modelCallId: 'call-1',
        messageId: 'message-1',
        partIndexStart: 0,
        partIndexEnd: 0,
        bodyState: 'available' as const,
        parts: [{ partIndex: 0, type: 'text-delta', occurredAt: '2026-09-02T20:20:20.000Z', payload: { text: 'Resposta.' } }],
      },
    ];

    const expanded = expandResponsePartBatches(batches, events);
    expect(expanded.items[0]?.stepId).toBe('executor');
  });

  test('keeps journal tool events when their toolCallId is not covered by available batches', () => {
    const batches = [
      {
        id: 'batch-new',
        modelCallId: 'call-1',
        messageId: 'message-1',
        partIndexStart: 2,
        partIndexEnd: 2,
        bodyState: 'available' as const,
        parts: [{ partIndex: 2, type: 'text-delta', occurredAt: '2026-09-02T20:20:20.000Z', payload: { text: 'Resposta.' } }],
      },
      {
        id: 'batch-old',
        modelCallId: 'call-1',
        messageId: 'message-1',
        partIndexStart: 0,
        partIndexEnd: 1,
        bodyState: 'purged' as const,
        parts: null,
      },
    ];
    const expanded = expandResponsePartBatches(batches, []);
    expect(expanded.coveredToolCallIds).toEqual(new Set());
    expect(expanded.coveredMessageIds).toEqual(new Set(['message-1']));
  });

  test('expands assistant stream parts before journal side effects when batches are unavailable', () => {
    const events = [
      {
        id: 'model-request',
        sequence: 1,
        type: 'model.request',
        modelCallId: 'call-1',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:20.000Z',
      },
      {
        id: 'tool-started',
        sequence: 2,
        type: 'tool.call.started',
        modelCallId: 'call-1',
        toolCallId: 'tool-1',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:28.000Z',
        payload: { toolName: 'post_task_comment' },
      },
      {
        id: 'comment-posted',
        sequence: 3,
        type: 'task.comment.posted',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:29.000Z',
      },
      {
        id: 'tool-completed',
        sequence: 4,
        type: 'tool.result',
        modelCallId: 'call-1',
        toolCallId: 'tool-1',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:30.000Z',
        payload: { toolName: 'post_task_comment', output: { success: true } },
      },
    ];
    const expanded = expandMessageStreamToTimelineItems(
      {
        id: 'message-1',
        role: 'assistant',
        stepId: 'executor',
        createdAt: '2026-09-02T21:27:34.000Z',
        streamParts: [
          { type: 'reasoning-delta', text: 'Vou registrar o comentário na task.' },
          { type: 'tool-call', toolCallId: 'tool-1', toolName: 'post_task_comment', input: { body: 'Teste' } },
          { type: 'tool-result', toolCallId: 'tool-1', toolName: 'post_task_comment', output: { success: true } },
          { type: 'reasoning-delta', text: 'Comment recorded.' },
          { type: 'text-delta', text: 'Vou registrar o comentário na task e encaminhar ao próximo passo.' },
        ],
      },
      events,
      0,
      1,
    );

    expect(expanded.items.map((item) => item.title)).toEqual(['Reasoning', 'post_task_comment', 'Reasoning', 'Response']);
    expect(expanded.items[0]?.occurredAt.getTime()).toBeLessThan(new Date('2026-09-02T21:27:28.000Z').getTime());
    expect(expanded.items[1]?.occurredAt.toISOString()).toBe('2026-09-02T21:27:28.000Z');
    expect(expanded.items[2]?.occurredAt.getTime()).toBeGreaterThan(new Date('2026-09-02T21:27:30.000Z').getTime());
    expect(expanded.items[3]?.occurredAt.getTime()).toBeGreaterThan(expanded.items[2]!.occurredAt.getTime());
    expect(expanded.coveredToolCallIds).toEqual(new Set(['tool-1']));
  });

  test('matches stream tools without call ids to journal events in execution order', () => {
    const events = [
      {
        id: 'tool-list-started',
        sequence: 1,
        type: 'tool.call.started',
        toolCallId: 'journal-list',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:28.000Z',
        payload: { toolName: 'list_task_comments' },
      },
      {
        id: 'tool-post-started',
        sequence: 2,
        type: 'tool.call.started',
        toolCallId: 'journal-post',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:29.000Z',
        payload: { toolName: 'MCP: tool' },
      },
      {
        id: 'tool-post-completed',
        sequence: 3,
        type: 'tool.call.completed',
        toolCallId: 'journal-post',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:30.000Z',
        payload: { toolName: 'MCP: tool', output: { success: true } },
      },
      {
        id: 'tool-send-started',
        sequence: 4,
        type: 'tool.call.started',
        toolCallId: 'journal-send',
        stepId: 'executor',
        occurredAt: '2026-09-02T21:27:31.000Z',
        payload: { toolName: 'MCP: tool' },
      },
    ];
    const expanded = expandMessageStreamToTimelineItems(
      {
        id: 'message-1',
        role: 'assistant',
        stepId: 'executor',
        createdAt: '2026-09-02T21:27:34.000Z',
        streamParts: [
          { type: 'reasoning-delta', text: 'Vou registrar o comentário.' },
          { type: 'tool-call', toolName: 'list_task_comments', input: { limit: 10 } },
          { type: 'tool-call', toolName: 'post_task_comment', input: { body: 'Teste' } },
          { type: 'tool-result', toolName: 'post_task_comment', output: { success: true } },
          { type: 'tool-call', toolName: 'send_task', input: { instruction: 'Handoff' } },
          { type: 'reasoning-delta', text: 'Comment recorded.' },
          { type: 'text-delta', text: 'Fluxo concluído.' },
        ],
      },
      events,
      0,
      1,
    );

    expect(expanded.items.map((item) => item.title)).toEqual(['Reasoning', 'list_task_comments', 'post_task_comment', 'send_task', 'Reasoning', 'Response']);
    expect(expanded.items[1]?.occurredAt.toISOString()).toBe('2026-09-02T21:27:28.000Z');
    expect(expanded.items[2]?.occurredAt.toISOString()).toBe('2026-09-02T21:27:29.000Z');
    expect(expanded.items[3]?.occurredAt.toISOString()).toBe('2026-09-02T21:27:31.000Z');
    expect(expanded.items[4]?.occurredAt.getTime()).toBeGreaterThan(new Date('2026-09-02T21:27:30.000Z').getTime());
    expect(expanded.coveredToolCallIds).toEqual(new Set(['journal-list', 'journal-post', 'journal-send']));
  });

  test('filters top-level groups to agent steps and structural parents with children', () => {
    const records = [
      { stepId: 'executor', stepName: 'Executor', agentName: 'Cursor Agent', input: 'task', status: 'completed' as const, attempt: 1 },
      { stepId: 'finalizado', stepName: 'Finalizado', input: 'task', status: 'completed' as const, attempt: 1 },
      { stepId: 'task-step', stepName: 'Task', input: 'task', status: 'completed' as const, attempt: 1 },
    ];
    const groups = buildActivityGroups(
      [
        { id: 'executor', occurredAt: new Date('2026-09-02T11:00:30.000Z'), order: 1, stepId: 'executor', kind: 'tool', title: 'tool' },
        { id: 'finalizado', occurredAt: new Date('2026-09-02T11:01:30.000Z'), order: 2, stepId: 'finalizado', kind: 'step', title: 'done' },
        { id: 'task-step', occurredAt: new Date('2026-09-02T11:02:30.000Z'), order: 3, stepId: 'task-step', kind: 'step', title: 'task' },
      ],
      records,
      'Task',
      'Overall execution context',
    );

    expect(groups.map((group) => group.title)).toEqual(['Executor']);
    expect(isAgentStep(records[0]!)).toBe(true);
    expect(isAgentStep(records[1]!)).toBe(false);
  });

  test('assigns legacy model requests to the matching attempt time window', () => {
    const records = [
      {
        stepId: 'step-1',
        stepName: 'Avaliador',
        input: 'primeira',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-08-19T00:27:53.307Z',
        completedAt: '2026-08-19T02:27:02.202Z',
      },
      {
        stepId: 'step-1',
        stepName: 'Avaliador',
        input: 'segunda',
        status: 'completed' as const,
        attempt: 2,
        startedAt: '2026-08-19T02:27:02.213Z',
        completedAt: '2026-08-19 04:14:36',
      },
    ];

    expect(resolveTimelineRecord({ stepId: 'step-1', occurredAt: new Date('2026-08-19T00:27:53.345Z') }, records)?.attempt).toBe(1);
    expect(resolveTimelineRecord({ stepId: 'step-1', occurredAt: new Date('2026-08-19T02:27:02.253Z') }, records)?.attempt).toBe(2);
    expect(resolveTimelineRecord({ stepId: 'step-1', occurredAt: new Date('2026-08-19T04:14:36.150Z') }, records)?.attempt).toBe(2);
  });

  test('uses the message attempt hint when legacy timestamps only have second precision', () => {
    const records = [1, 2].map((attempt) => ({
      stepId: 'step-1',
      stepName: 'Avaliador',
      input: `tentativa ${attempt}`,
      status: 'completed' as const,
      attempt,
    }));

    expect(resolveTimelineRecord({ stepId: 'step-1', attemptHint: 1, occurredAt: new Date('2026-08-19T02:27:02Z') }, records)?.attempt).toBe(1);
    expect(resolveTimelineRecord({ stepId: 'step-1', attemptHint: 2, occurredAt: new Date('2026-08-19T02:27:02Z') }, records)?.attempt).toBe(2);
  });

  test('nests parallel child groups under the parent step in execution order', () => {
    const records = [
      { stepId: 'parallel', stepName: 'Paralelo', input: 'shared', status: 'completed' as const, attempt: 1, startedAt: '2026-09-02T11:00:00.000Z' },
      {
        stepId: 'task-1',
        stepName: 'Tarefa 1',
        parentStepId: 'parallel',
        agentName: 'Agent A',
        input: 'shared',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T11:01:00.000Z',
      },
      {
        stepId: 'task-2',
        stepName: 'Tarefa 2',
        parentStepId: 'parallel',
        agentName: 'Agent B',
        input: 'shared',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T11:02:00.000Z',
      },
    ];
    const groups = buildActivityGroups(
      [
        { id: 'a', occurredAt: new Date('2026-09-02T11:02:00.000Z'), order: 1, stepId: 'task-2', kind: 'tool', title: 'tool-b' },
        { id: 'b', occurredAt: new Date('2026-09-02T11:01:00.000Z'), order: 2, stepId: 'task-1', kind: 'tool', title: 'tool-a' },
        { id: 'c', occurredAt: new Date('2026-09-02T11:00:30.000Z'), order: 3, stepId: 'parallel', kind: 'step', title: 'parent' },
      ],
      records,
      'Task',
      'Overall execution context',
    );

    expect(groups.map((group) => group.title)).toEqual(['Paralelo']);
    expect(groups[0]?.children.map((child) => child.title)).toEqual(['Tarefa 1', 'Tarefa 2']);
  });

  test('orders groups by execution sequence even when records arrive out of order', () => {
    const records = [
      {
        stepId: 'task-2',
        stepName: 'Tarefa 2',
        agentName: 'Agent B',
        input: 'shared',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T11:02:00.000Z',
      },
      {
        stepId: 'task-1',
        stepName: 'Tarefa 1',
        agentName: 'Agent A',
        input: 'shared',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T11:01:00.000Z',
      },
      {
        stepId: 'executor',
        stepName: 'Executor',
        agentName: 'Cursor Agent',
        input: 'task',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T11:00:00.000Z',
      },
    ];
    const groups = buildActivityGroups(
      [
        { id: 'b', occurredAt: new Date('2026-09-02T11:02:00.000Z'), order: 1, stepId: 'task-2', kind: 'tool', title: 'tool-b' },
        { id: 'a', occurredAt: new Date('2026-09-02T11:01:00.000Z'), order: 2, stepId: 'task-1', kind: 'tool', title: 'tool-a' },
        { id: 'c', occurredAt: new Date('2026-09-02T11:00:30.000Z'), order: 3, stepId: 'executor', kind: 'step', title: 'executor' },
      ],
      records,
      'Task',
      'Overall execution context',
    );

    expect(groups.map((group) => group.title)).toEqual(['Executor', 'Tarefa 1', 'Tarefa 2']);
  });

  test('nests sub-agency groups and interleaves them chronologically with root groups', () => {
    const invocationPath = [
      {
        agencyId: 'inner-agency',
        agencyName: 'Inner',
        wrapperStepId: 'delegate',
        wrapperStepName: 'Delegate',
        wrapperVisitId: 'visit-delegate',
        wrapperAttempt: 1,
      },
    ];
    const records = [
      {
        stepId: 'executor',
        stepName: 'Executor',
        agentName: 'Cursor Agent',
        input: 'task',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T10:00:00.000Z',
      },
      {
        stepId: 'inner-work',
        stepName: 'Work',
        agentName: 'Inner Agent',
        input: 'delegate',
        status: 'completed' as const,
        attempt: 1,
        startedAt: '2026-09-02T10:05:00.000Z',
        invocationPath,
      },
      {
        stepId: 'review',
        stepName: 'Review',
        agentName: 'Cursor Agent',
        input: 'continue',
        status: 'running' as const,
        attempt: 1,
        startedAt: '2026-09-02T10:10:00.000Z',
      },
    ];
    const groups = buildActivityGroups(
      [
        { id: 'executor', occurredAt: new Date('2026-09-02T10:00:30.000Z'), order: 1, stepId: 'executor', kind: 'tool', title: 'executor-tool' },
        { id: 'inner', occurredAt: new Date('2026-09-02T10:05:30.000Z'), order: 2, stepId: 'inner-work', kind: 'tool', title: 'inner-tool' },
        { id: 'review', occurredAt: new Date('2026-09-02T10:10:30.000Z'), order: 3, stepId: 'review', kind: 'tool', title: 'review-tool' },
      ],
      records,
      'Task',
      'Overall execution context',
    );
    const nested = nestSubagencyActivityGroups(groups, records);
    const timeline = buildInterleavedActivityTimeline(groups, records);

    expect(nested.root.map((group) => group.title)).toEqual(['Executor', 'Review']);
    expect(nested.subagencyGroups).toHaveLength(1);
    expect(nested.subagencyGroups[0]?.agencyName).toBe('Inner');
    expect(timeline.map((entry) => (entry.kind === 'group' ? entry.group.title : entry.group.key))).toEqual(['Executor', 'visit-delegate', 'Review']);
    expect(activityGroupSortTime(groups[0]!)).toBe(new Date('2026-09-02T10:00:30.000Z').getTime());
  });

  test('nests sub-agency groups when the execution record has no attempt at index zero', () => {
    const invocationPath = [
      {
        agencyId: 'inner-agency',
        agencyName: 'Inner',
        wrapperStepId: 'delegate',
        wrapperStepName: 'Delegate',
        wrapperVisitId: 'visit-delegate',
        wrapperAttempt: 1,
      },
    ];
    const records = [
      {
        stepId: 'inner-work',
        stepName: 'Work',
        agentName: 'Inner',
        input: 'delegate',
        status: 'completed' as const,
        startedAt: '2026-09-02T10:05:00.000Z',
        invocationPath,
      },
    ];
    const groups = buildActivityGroups(
      [{ id: 'inner', occurredAt: new Date('2026-09-02T10:05:30.000Z'), order: 1, stepId: 'inner-work', kind: 'tool', title: 'inner-tool' }],
      records,
      'Task',
      'Overall execution context',
    );
    const nested = nestSubagencyActivityGroups(groups, records);

    expect(nested.root).toHaveLength(0);
    expect(nested.subagencyGroups).toHaveLength(1);
    expect(nested.subagencyGroups[0]?.groups.map((group) => group.title)).toEqual(['Work']);
  });
});

test('groups raw deltas without losing whitespace or mixing separate model calls', () => {
  const makeBatch = (id: string, offset: number, deltas: string[]) => ({
    id,
    modelCallId: id,
    messageId: `message-${id}`,
    partIndexStart: 0,
    partIndexEnd: deltas.length - 1,
    bodyState: 'available' as const,
    parts: deltas.map((text, partIndex) => ({ partIndex, type: 'text-delta', occurredAt: new Date(offset + partIndex).toISOString(), payload: { text } })),
  });
  const expanded = expandResponsePartBatches(
    [makeBatch('first', 1000, ['L', 'IL', 'KA', '_AUD', 'IT', '_OK', '\n', ' espaço']), makeBatch('second', 2000, ['ha', 'ha'])],
    [],
  );
  expect(expanded.items.map((item) => item.preview)).toEqual(['LILKA_AUDIT_OK\n espaço', 'haha']);
});
