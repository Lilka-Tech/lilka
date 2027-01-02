import { describe, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  buildChildTraceSummaries,
  buildRunTraceSummary,
  classifyToolFailureCategory,
  collectChildExecutionExports,
  computeFirstTurnInputTokens,
} from '@/cli/commands/run/trace';
import { StepUsageAccumulator } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService, type FullExecutionExport } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import type { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { DiscoveryTools } from '@/server/lilka/tools/outbound/tools/runtime/discovery-runtime.definitions';
import { isNonZeroCommandExitPayload, toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';

function makeModelCall(overrides: Partial<ExecutionModelCallEntity> & { metadata?: Record<string, unknown> }): ExecutionModelCallEntity {
  return {
    id: 'call-1',
    executionId: 'exec-1',
    idempotencyKey: 'key-1',
    phase: 'initial',
    backendAttempt: 1,
    status: 'completed',
    preparedAt: new Date('2026-12-22T01:00:00Z'),
    createdAt: new Date('2026-12-22T01:00:00Z'),
    updatedAt: new Date('2026-12-22T01:00:01Z'),
    nextPartIndex: 0,
    usage: null,
    ...overrides,
  } as ExecutionModelCallEntity;
}

function makeEvent(overrides: Partial<TraceEventEntity>): TraceEventEntity {
  return {
    id: 'evt-1',
    traceId: 'exec-1',
    sequence: 1,
    type: 'model.response.completed',
    occurredAt: new Date('2026-12-22T01:00:01Z'),
    payload: {},
    ...overrides,
  } as TraceEventEntity;
}

describe('CLI trace summary & Step-1 firstTurnInputTokens', () => {
  it('prefers firstStepInputTokens on the first non-compaction modelCall over multi-step inputTokens sum', () => {
    const calls = [
      makeModelCall({
        id: 'call-compaction',
        phase: 'compaction',
        preparedAt: new Date('2026-12-22T00:59:59Z'),
        usage: { inputTokens: 12_000, firstStepInputTokens: 12_000 },
      }),
      makeModelCall({
        id: 'call-main',
        phase: 'initial',
        preparedAt: new Date('2026-12-22T01:00:00Z'),
        usage: { inputTokens: 48_000, outputTokens: 1_200, firstStepInputTokens: 2_150 },
      }),
    ];

    expect(computeFirstTurnInputTokens(calls, [])).toBe(2_150);
  });

  it('reads firstStepInputTokens from modelCall metadata or finish-step/model.step events before call.usage.inputTokens', () => {
    const callWithMeta = makeModelCall({
      usage: { inputTokens: 30_000 },
      metadata: { firstStepInputTokens: 1_900 },
    });
    expect(computeFirstTurnInputTokens([callWithMeta], [])).toBe(1_900);

    const legacyCall = makeModelCall({ usage: { inputTokens: 30_000 } });
    const stepEvents = [
      makeEvent({ sequence: 1, type: 'finish-step', payload: { usage: { inputTokens: 2_050, outputTokens: 120 } } }),
      makeEvent({ sequence: 2, type: 'finish-step', payload: { usage: { inputTokens: 9_800, outputTokens: 200 } } }),
    ];
    expect(computeFirstTurnInputTokens([legacyCall], stepEvents)).toBe(2_050);

    const modelStepEvents = [makeEvent({ sequence: 1, type: 'model.step.completed', payload: { usage: { promptTokens: 2_220 } } })];
    expect(computeFirstTurnInputTokens([legacyCall], modelStepEvents)).toBe(2_220);
  });

  it('retains Step-1 and cumulative usage on failed/cancelled (timed-out) model calls', () => {
    const failedCall = makeModelCall({
      status: 'failed',
      usage: { inputTokens: 14_500, outputTokens: 640, totalTokens: 15_140, firstStepInputTokens: 2_300 },
    });
    const exported: FullExecutionExport = {
      execution: { id: 'exec-timeout', status: 'failed' } as FullExecutionExport['execution'],
      modelCalls: [failedCall],
      events: [],
      summary: {
        inputTokens: 14_500,
        cachedInputTokens: 4_000,
        outputTokens: 640,
        reasoningTokens: 0,
        totalTokens: 15_140,
        modelCallCount: 1,
        toolCallCount: 3,
        toolErrorCount: 0,
        hookMutationCount: 0,
        durationMs: 120_000,
      },
    };

    const summary = buildRunTraceSummary(exported, 120_000);
    expect(summary.inputTokens).toBe(14_500);
    expect(summary.firstTurnInputTokens).toBe(2_300);
    expect(summary.totalTokens).toBe(15_140);
  });

  it('falls back to call.usage.inputTokens and model.response events for legacy traces without firstStepInputTokens', () => {
    const legacyCall = makeModelCall({ usage: { inputTokens: 512 } });
    expect(computeFirstTurnInputTokens([legacyCall], [])).toBe(512);

    const eventOnly = [makeEvent({ type: 'model.response.completed', payload: { usage: { prompt_tokens: 777 } } })];
    expect(computeFirstTurnInputTokens([], eventOnly)).toBe(777);
  });
});

describe('StepUsageAccumulator', () => {
  it('captures Step-1 inputTokens and accumulates totals across multiple finish-step chunks', () => {
    const tracker = new StepUsageAccumulator();
    tracker.capture({ type: 'text-delta' });
    tracker.capture({ type: 'finish-step', usage: { inputTokens: 2_100, outputTokens: 150, cachedInputTokens: 500, totalTokens: 2_250 } });
    tracker.capture({ type: 'finish-step', usage: { inputTokens: 6_400, outputTokens: 300, cachedInputTokens: 2_000, totalTokens: 6_700 } });

    expect(tracker.getFirstStepInputTokens()).toBe(2_100);
    expect(tracker.getAccumulatedUsage()).toMatchObject({
      inputTokens: 8_500,
      outputTokens: 450,
      cachedInputTokens: 2_500,
      totalTokens: 8_950,
    });

    const interrupted = tracker.buildInterruptedPayload(new Error('timeout'), 1);
    expect(interrupted.metadata).toEqual({ firstStepInputTokens: 2_100 });
    expect(interrupted.usage).toMatchObject({
      inputTokens: 8_500,
      outputTokens: 450,
      firstStepInputTokens: 2_100,
    });

    const completed = tracker.buildCompletedPayload('stop', { inputTokens: 8_500, outputTokens: 450, totalTokens: 8_950 });
    expect(completed.metadata).toEqual({ firstStepInputTokens: 2_100 });
    expect(completed.usage).toMatchObject({
      inputTokens: 8_500,
      outputTokens: 450,
      firstStepInputTokens: 2_100,
    });
  });

  it('omits usage on interrupted runs when no step finished with positive tokens', () => {
    const tracker = new StepUsageAccumulator();
    tracker.capture({ type: 'finish-step', usage: { inputTokens: 0, outputTokens: 0 } });

    const interrupted = tracker.buildInterruptedPayload(new Error('aborted'));
    expect(interrupted.usage).toBeUndefined();
    expect(interrupted.metadata).toBeUndefined();
  });
});

describe('CLI trace diagnostics', () => {
  it('computes boot/LLM/tool timing, retries, rework loops, and categorized tool errors from trace events', () => {
    const events: TraceEventEntity[] = [
      makeEvent({ sequence: 1, type: 'tool.call.started', toolCallId: 'tc-1', occurredAt: new Date('2026-12-22T01:00:01.000Z') }),
      makeEvent({ sequence: 2, type: 'tool.call.completed', toolCallId: 'tc-1', occurredAt: new Date('2026-12-22T01:00:02.500Z') }),
      makeEvent({ sequence: 3, type: 'tool.call.started', toolCallId: 'tc-2', occurredAt: new Date('2026-12-22T01:00:03.000Z') }),
      makeEvent({
        sequence: 4,
        type: 'tool.call.failed',
        toolCallId: 'tc-2',
        occurredAt: new Date('2026-12-22T01:00:03.500Z'),
        payload: { errorCode: 'ENOENT', error: 'No such file or directory' },
      }),
      makeEvent({
        sequence: 5,
        type: 'tool.call.failed',
        toolCallId: 'tc-3',
        occurredAt: new Date('2026-12-22T01:00:04.000Z'),
        payload: { error: 'Invalid input: missing required parameter path' },
      }),
      makeEvent({
        sequence: 6,
        type: 'tool.call.failed',
        toolCallId: 'tc-4',
        occurredAt: new Date('2026-12-22T01:00:04.500Z'),
        payload: { errorCode: 'EACCES', error: 'Permission denied' },
      }),
      makeEvent({
        sequence: 7,
        type: 'tool.call.failed',
        toolCallId: 'tc-5',
        occurredAt: new Date('2026-12-22T01:00:05.000Z'),
        payload: { output: { exitCode: 1, stderr: 'AssertionError' }, errorCode: 'TOOL_EXECUTION_FAILED' },
      }),
      makeEvent({
        sequence: 8,
        type: 'tool.call.failed',
        toolCallId: 'tc-6',
        occurredAt: new Date('2026-12-22T01:00:05.500Z'),
        payload: { error: 'Command timed out after 30000ms' },
      }),
      makeEvent({
        sequence: 9,
        type: 'tool.call.failed',
        toolCallId: 'tc-7',
        occurredAt: new Date('2026-12-22T01:00:06.000Z'),
        payload: { error: 'Unexpected mystery failure' },
      }),
      makeEvent({ sequence: 10, type: 'model.continuation_handoff', occurredAt: new Date('2026-12-22T01:00:06.500Z') }),
      makeEvent({ sequence: 11, type: 'model.fallback', occurredAt: new Date('2026-12-22T01:00:07.000Z') }),
      makeEvent({ sequence: 12, type: 'step.quality_gate.result', payload: { approved: false } }),
      makeEvent({ sequence: 13, type: 'step.quality_gate.result', payload: { passed: false } }),
      makeEvent({ sequence: 14, type: 'step.quality_gate.result', payload: { approved: true, passed: true } }),
    ];

    const exported: FullExecutionExport = {
      execution: { id: 'exec-diag', status: 'completed' } as FullExecutionExport['execution'],
      modelCalls: [makeModelCall({ usage: { inputTokens: 1_000, firstStepInputTokens: 400 } })],
      events,
      summary: {
        inputTokens: 1_000,
        cachedInputTokens: 0,
        outputTokens: 200,
        reasoningTokens: 0,
        totalTokens: 1_200,
        modelCallCount: 2,
        toolCallCount: 7,
        toolErrorCount: 6,
        hookMutationCount: 0,
        durationMs: 8_000,
      },
    };

    const summary = buildRunTraceSummary(exported, 10_250);
    expect(summary.toolErrorCount).toBe(6);
    expect(summary.diagnostics).toEqual({
      bootAndTeardownMs: 2_250,
      toolExecMs: 2_000,
      llmWaitMs: 6_000,
      retryCount: 2,
      reworkCount: 2,
      commandExitNonZeroCount: 1,
      harnessErrorCount: 5,
      toolErrorsByCategory: {
        not_found: 1,
        validation: 1,
        permission: 1,
        execution: 1,
        timeout: 1,
        other: 1,
      },
    });
  });

  it('classifies tool failure payloads accurately, separates non-zero command exits from harness errors, and omits zero-count categories', () => {
    expect(classifyToolFailureCategory({ error: 'Unknown tool foo' })).toBe('not_found');
    expect(classifyToolFailureCategory({ output: { exitCode: 2 } })).toBe('execution');
    expect(classifyToolFailureCategory({})).toBe('other');

    expect(toolExecutionFailureCode({ exitCode: 1, stderr: 'AssertionError' })).toBe('TOOL_EXECUTION_FAILED');
    expect(toolExecutionFailureCode({ error: 'Permission denied for tool "list_task_comments"' })).toBe('TOOL_EXECUTION_FAILED');
    expect(toolExecutionFailureCode({ success: false, isError: true, code: 'TOOL_PERMISSION_DENIED', error: 'Permission denied' })).toBe(
      'TOOL_PERMISSION_DENIED',
    );
    expect(toolExecutionFailureCode({ success: false, isError: true, code: 'INVALID_TOOL_CALL', error: 'Invalid execute_tools call' })).toBe(
      'INVALID_TOOL_CALL',
    );
    expect(toolExecutionFailureCode({ success: false })).toBeNull();
    expect(toolExecutionFailureCode({ ok: false })).toBeNull();
    expect(toolExecutionFailureCode({ tools: [], total: 0, error: 'Invalid regex' })).toBeNull();
    expect(isNonZeroCommandExitPayload({ exitCode: 1, stderr: 'AssertionError' })).toBe(true);
    expect(isNonZeroCommandExitPayload({ output: { exitCode: 1, stderr: '1 fail' }, errorCode: 'TOOL_EXECUTION_FAILED' })).toBe(true);
    expect(isNonZeroCommandExitPayload({ result: { exitCode: 2 } })).toBe(true);
    expect(isNonZeroCommandExitPayload({ exitCode: 0 })).toBe(false);
    expect(isNonZeroCommandExitPayload({ output: { exitCode: 124, timedOut: true }, errorCode: 'TOOL_EXECUTION_FAILED' })).toBe(false);
    expect(isNonZeroCommandExitPayload({ errorCode: 'EACCES', output: { exitCode: 1 } })).toBe(false);
    expect(isNonZeroCommandExitPayload({ code: 'TOOL_LOOP_CIRCUIT_BREAKER', exitCode: 1 })).toBe(false);
    expect(isNonZeroCommandExitPayload({ isError: true, exitCode: 1 })).toBe(false);
    expect(isNonZeroCommandExitPayload(null)).toBe(false);
    expect(isNonZeroCommandExitPayload('error string')).toBe(false);

    const emptySummary = buildRunTraceSummary(null, 500);
    expect(emptySummary.diagnostics).toEqual({
      bootAndTeardownMs: 500,
      toolExecMs: 0,
      llmWaitMs: 0,
      retryCount: 0,
      reworkCount: 0,
      commandExitNonZeroCount: 0,
      harnessErrorCount: 0,
      toolErrorsByCategory: {},
    });
  });

  it('clarifies search_tools return shape for Code Mode callers', () => {
    expect(DiscoveryTools.search_tools.description).toContain('{ tools, total, offset, hasMore, nextOffset?, groups?, matchMode, error? }');
    expect(DiscoveryTools.search_tools.description).toContain('zero mid-JSON truncation');
  });
});

describe('CLI child Line & subagent trace aggregation', () => {
  function makeExport(overrides: {
    id: string;
    taskId?: string | null;
    agencyId?: string | null;
    status?: FullExecutionExport['execution']['status'];
    firstStepInputTokens?: number;
    summary: FullExecutionExport['summary'];
    events?: TraceEventEntity[];
  }): FullExecutionExport {
    return {
      execution: {
        id: overrides.id,
        taskId: overrides.taskId ?? null,
        agencyId: overrides.agencyId ?? null,
        status: overrides.status ?? 'completed',
      } as FullExecutionExport['execution'],
      modelCalls:
        overrides.firstStepInputTokens !== undefined
          ? [
              makeModelCall({
                executionId: overrides.id,
                usage: { inputTokens: overrides.summary.inputTokens, firstStepInputTokens: overrides.firstStepInputTokens },
              }),
            ]
          : [],
      events: overrides.events ?? [],
      summary: overrides.summary,
    };
  }

  it('aggregates tokens, counts, retries, rework loops, and categorized tool errors across parent and child traces', () => {
    const parent = makeExport({
      id: 'trace-parent',
      firstStepInputTokens: 2_100,
      events: [
        makeEvent({ traceId: 'trace-parent', sequence: 1, type: 'tool.call.started', toolCallId: 'p-1', occurredAt: new Date('2026-12-22T01:00:01.000Z') }),
        makeEvent({ traceId: 'trace-parent', sequence: 2, type: 'tool.call.completed', toolCallId: 'p-1', occurredAt: new Date('2026-12-22T01:00:03.000Z') }),
        makeEvent({ traceId: 'trace-parent', sequence: 3, type: 'model.fallback', occurredAt: new Date('2026-12-22T01:00:04.000Z') }),
        makeEvent({
          traceId: 'trace-parent',
          sequence: 4,
          type: 'tool.call.failed',
          toolCallId: 'p-2',
          payload: { errorCode: 'ENOENT', error: 'No such file' },
        }),
      ],
      summary: {
        inputTokens: 10_000,
        cachedInputTokens: 3_000,
        outputTokens: 1_200,
        reasoningTokens: 200,
        totalTokens: 11_400,
        modelCallCount: 2,
        toolCallCount: 3,
        toolErrorCount: 1,
        hookMutationCount: 1,
        durationMs: 12_000,
      },
    });

    const childLine = makeExport({
      id: 'trace-child-line',
      taskId: 'task-line-1',
      agencyId: 'line-review-1',
      firstStepInputTokens: 4_500,
      events: [
        makeEvent({ traceId: 'trace-child-line', sequence: 1, type: 'tool.call.started', toolCallId: 'c-1', occurredAt: new Date('2026-12-22T01:00:02.000Z') }),
        makeEvent({
          traceId: 'trace-child-line',
          sequence: 2,
          type: 'tool.call.completed',
          toolCallId: 'c-1',
          occurredAt: new Date('2026-12-22T01:00:05.000Z'),
        }),
        makeEvent({ traceId: 'trace-child-line', sequence: 3, type: 'step.quality_gate.result', payload: { approved: false } }),
        makeEvent({ traceId: 'trace-child-line', sequence: 4, type: 'step.quality_gate.result', payload: { passed: false } }),
        makeEvent({ traceId: 'trace-child-line', sequence: 5, type: 'model.continuation_handoff' }),
        makeEvent({
          traceId: 'trace-child-line',
          sequence: 6,
          type: 'tool.call.failed',
          toolCallId: 'c-2',
          payload: { errorCode: 'ENOENT', error: 'File not found' },
        }),
        makeEvent({
          traceId: 'trace-child-line',
          sequence: 7,
          type: 'tool.call.failed',
          toolCallId: 'c-3',
          payload: { output: { exitCode: 1 }, errorCode: 'TOOL_EXECUTION_FAILED' },
        }),
      ],
      summary: {
        inputTokens: 45_000,
        cachedInputTokens: 20_000,
        outputTokens: 6_500,
        reasoningTokens: 800,
        totalTokens: 52_300,
        modelCallCount: 6,
        toolCallCount: 14,
        toolErrorCount: 2,
        hookMutationCount: 2,
        durationMs: 9_000,
      },
    });

    const summary = buildRunTraceSummary(parent, 14_000, [childLine]);
    expect(summary.inputTokens).toBe(55_000);
    expect(summary.cachedInputTokens).toBe(23_000);
    expect(summary.outputTokens).toBe(7_700);
    expect(summary.reasoningTokens).toBe(1_000);
    expect(summary.totalTokens).toBe(63_700);
    expect(summary.firstTurnInputTokens).toBe(2_100);
    expect(summary.modelCallCount).toBe(8);
    expect(summary.toolCallCount).toBe(17);
    expect(summary.toolErrorCount).toBe(3);
    expect(summary.hookMutationCount).toBe(3);
    expect(summary.durationMs).toBe(12_000);
    expect(summary.diagnostics).toEqual({
      bootAndTeardownMs: 2_000,
      toolExecMs: 5_000,
      llmWaitMs: 14_000,
      retryCount: 2,
      reworkCount: 2,
      commandExitNonZeroCount: 1,
      harnessErrorCount: 2,
      toolErrorsByCategory: {
        not_found: 2,
        execution: 1,
      },
    });

    const childSummaries = buildChildTraceSummaries([childLine]);
    expect(childSummaries).toEqual([
      {
        traceId: 'trace-child-line',
        taskId: 'task-line-1',
        agencyId: 'line-review-1',
        status: 'completed',
        inputTokens: 45_000,
        cachedInputTokens: 20_000,
        outputTokens: 6_500,
        reasoningTokens: 800,
        modelCallCount: 6,
        toolCallCount: 14,
        toolErrorCount: 2,
        reworkCount: 2,
        durationMs: 9_000,
      },
    ]);
  });

  it('falls back to first child firstTurnInputTokens when parent has zero', () => {
    const parent = makeExport({
      id: 'trace-parent-empty',
      summary: {
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
        totalTokens: 0,
        modelCallCount: 0,
        toolCallCount: 0,
        toolErrorCount: 0,
        hookMutationCount: 0,
        durationMs: 5_000,
      },
    });
    const child = makeExport({
      id: 'trace-child-1',
      firstStepInputTokens: 1_850,
      summary: {
        inputTokens: 5_000,
        cachedInputTokens: 1_000,
        outputTokens: 300,
        reasoningTokens: 0,
        totalTokens: 5_300,
        modelCallCount: 2,
        toolCallCount: 1,
        toolErrorCount: 0,
        hookMutationCount: 0,
        durationMs: 4_000,
      },
    });

    const summary = buildRunTraceSummary(parent, 5_500, [child]);
    expect(summary.firstTurnInputTokens).toBe(1_850);
    expect(summary.inputTokens).toBe(5_000);
  });

  it('collectChildExecutionExports queries project child traces and ignores failed exports cleanly', async () => {
    const findMock = mock(async () => [{ id: 'child-ok' }, { id: 'child-fail' }, { id: 'child-null' }]);
    const okExport = makeExport({
      id: 'child-ok',
      taskId: 'task-1',
      agencyId: 'line-1',
      summary: {
        inputTokens: 100,
        cachedInputTokens: 10,
        outputTokens: 20,
        reasoningTokens: 0,
        totalTokens: 120,
        modelCallCount: 1,
        toolCallCount: 1,
        toolErrorCount: 0,
        hookMutationCount: 0,
        durationMs: 500,
      },
    });
    const exportFullExecution = mock(async (id: string) => {
      if (id === 'child-ok') return okExport;
      if (id === 'child-fail') throw new Error('corrupt trace');
      return null;
    });
    const fakeDataSource = { getRepository: () => ({ find: findMock }) };
    const fakeApp = {
      get: (token: unknown) => {
        if (token === DataSource) return fakeDataSource;
        if (token === ExecutionTraceService) return { exportFullExecution };
        return null;
      },
    };

    const startedAtMs = Date.parse('2026-12-22T01:00:00.000Z');
    const collected = await collectChildExecutionExports(fakeApp as never, {
      projectId: 'proj-1',
      parentTraceId: 'trace-parent',
      startedAtMs,
    });

    expect(findMock).toHaveBeenCalledTimes(1);
    const queryArg = (findMock.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0];
    expect(queryArg.where.projectId).toBe('proj-1');
    expect(queryArg.where.id).toBeDefined();
    expect(queryArg.where.createdAt).toBeDefined();
    expect(collected).toEqual([okExport]);
  });
});
