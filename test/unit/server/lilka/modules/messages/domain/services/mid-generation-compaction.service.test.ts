import { describe, expect, it } from 'bun:test';
import { encodeCompressionHookResult } from '@/server/lilka/messages/domain/services/compression-hook-selection';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { MidGenerationCompactionService } from '@/server/lilka/messages/domain/services/mid-generation-compaction.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MidGenerationCompactionService checkpoints', () => {
  it('persists a configured Hook compressor result without calling the default model', async () => {
    const content = new HookContentStore();
    const checkpoints: Array<Record<string, unknown>> = [];
    const service = new MidGenerationCompactionService(
      createPinoLoggerMock() as any,
      {
        append: async (input: Record<string, unknown>) => {
          checkpoints.push(input);
          return { id: 'checkpoint-hook', version: 1 };
        },
      } as any,
      {
        ensureTaskTrace: async () => ({ id: 'trace-hook' }),
        appendTaskEvent: async () => ({ id: 'event-hook' }),
        captureTaskContext: async () => ({ id: 'snapshot-hook' }),
      } as any,
      undefined,
      {
        execute: async (event: { boundary: string; phase: string }, state: Record<string, unknown>) => {
          if (event.boundary !== 'context' || event.phase !== 'before') return state;
          expect((state.context as { sourceText: string }).sourceText).toContain('read_file');
          return {
            context: {
              ...(state.context as object),
              messages: content.put(encodeCompressionHookResult('User decided to keep the file.')),
            },
          };
        },
      } as any,
      content,
    );
    const result = await service.compact({
      model: {} as any,
      userPrompt: 'Continue',
      steps: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'read_file',
          input: { path: '/safe/file' },
        },
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read_file',
          output: 'contents',
        },
      ] as any,
      contextWindow: 100,
      taskId: 'task-hook',
      projectId: 'project-hook',
    });
    expect(result).toMatchObject({
      summary: 'User decided to keep the file.',
      fallbackUsed: false,
      checkpointId: 'checkpoint-hook',
    });
    expect(checkpoints[0]).toMatchObject({
      summary: 'User decided to keep the file.',
      modelCallId: undefined,
    });
  });
  it('uses a bounded retained tail when the captured compression Hook skips the model compressor', async () => {
    const phases: string[] = [];
    const service = new MidGenerationCompactionService(
      createPinoLoggerMock() as any,
      {
        append: async () => {
          throw new Error('unexpected checkpoint');
        },
      } as any,
      {} as any,
      undefined,
      {
        execute: async (event: { boundary: string; phase: string }, state: Record<string, unknown>) => {
          phases.push(`${event.boundary}.${event.phase}`);
          return state;
        },
      } as any,
      new HookContentStore(),
    );
    const result = await service.compact({
      model: {} as any,
      userPrompt: 'continue',
      steps: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read_file',
          output: 'long result',
        },
      ] as any,
      contextWindow: 100,
      taskId: 'task-id',
      projectId: 'project-id',
    });
    expect(result).toMatchObject({ summary: '', fallbackUsed: true });
    expect(result.retainedSteps).toHaveLength(1);
    expect(phases).toEqual(['run.before', 'context.before', 'context.after', 'run.after']);
  });
  it('persists the failed model attempt, fallback checkpoint, trace event and resumed snapshot', async () => {
    const appended: Array<Record<string, unknown>> = [];
    const traceEvents: Array<Record<string, unknown>> = [];
    const snapshots: Array<Record<string, unknown>> = [];
    const checkpoints = {
      append: async (input: Record<string, unknown>) => {
        appended.push(input);
        return {
          id: `checkpoint-${appended.length}`,
          version: appended.length,
          ...input,
        };
      },
    };
    const traces = {
      ensureTaskTrace: async () => ({ id: 'trace-id' }),
      appendTaskEvent: async (_taskId: string, event: Record<string, unknown>) => {
        traceEvents.push(event);
        return { id: `event-${traceEvents.length}` };
      },
      captureTaskContext: async (_taskId: string, snapshot: Record<string, unknown>) => {
        snapshots.push(snapshot);
        return { id: `snapshot-${snapshots.length}` };
      },
    };
    const service = new MidGenerationCompactionService(createPinoLoggerMock() as any, checkpoints as any, traces as any);

    const result = await service.compact({
      model: {} as any,
      userPrompt: 'finish the task',
      steps: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'read_file',
          input: { path: '/safe/file' },
        },
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read_file',
          output: 'contents',
        },
      ] as any,
      contextWindow: 100,
      taskId: 'task-id',
      stepId: 'step-id',
      modelMetadata: {
        modelName: 'local-qwen',
        apiKey: 'must-not-reach-storage-unredacted',
      },
    });

    expect(result.summary).toContain('CHECKPOINT SUMMARY');
    expect(appended).toHaveLength(2);
    expect(appended[0]).toMatchObject({
      status: 'failed',
      reason: 'mid-generation-summary-failed',
    });
    expect(appended[1]).toMatchObject({
      reason: 'mid-generation-context-window-fallback',
      traceId: 'trace-id',
    });
    expect(traceEvents.map((event) => event.type)).toEqual(['context.compaction_failed', 'context.compacted']);
    expect(snapshots[0]).toMatchObject({
      stepId: 'step-id',
      context: {
        kind: 'mid-generation-resume',
        activeCheckpointId: 'checkpoint-2',
      },
    });
  });

  it('aborts compaction when the active checkpoint cannot be persisted', async () => {
    const service = new MidGenerationCompactionService(
      createPinoLoggerMock() as any,
      {
        append: async (input: Record<string, unknown>) => {
          if (input.status === 'failed') return { id: 'failed-checkpoint', version: 1, ...input };
          throw new Error('checkpoint storage unavailable');
        },
      } as any,
      {
        ensureTaskTrace: async () => ({ id: 'trace-id' }),
        appendTaskEvent: async () => ({ id: 'event-id' }),
        captureTaskContext: async () => ({ id: 'snapshot-id' }),
        recordGenerationPart: async () => undefined,
      } as any,
    );

    await expect(
      service.compact({
        model: {} as any,
        userPrompt: 'finish the task',
        steps: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'read_file',
            input: { path: '/safe/file' },
          },
        ] as any,
        contextWindow: 100,
        taskId: 'task-id',
      }),
    ).rejects.toThrow('checkpoint storage unavailable');
  });

  it('estimates real serialized token weight of large tool results instead of undercounting at 4000 chars', async () => {
    const snapshots: Array<Record<string, unknown>> = [];
    const service = new MidGenerationCompactionService(
      createPinoLoggerMock() as any,
      {
        append: async (input: Record<string, unknown>) => ({ id: 'cp-real-size', version: 1, ...input }),
      } as any,
      {
        ensureTaskTrace: async () => ({ id: 'trace-real-size' }),
        appendTaskEvent: async () => ({ id: 'event-real-size' }),
        captureTaskContext: async (_taskId: string, snapshot: Record<string, unknown>) => {
          snapshots.push(snapshot);
          return { id: 'snap-real-size' };
        },
      } as any,
    );

    // 10 steps each carrying a ~60 KB tool output (~25k tokens each -> ~250k total).
    // With a 100k context window (20% retained budget = 20k tokens), accurate estimation
    // must NOT retain all 10 steps (the old 4000-char estimate saw them as only ~10k tokens total).
    const steps = Array.from({ length: 10 }, (_, idx) => ({
      type: 'tool-result' as const,
      toolCallId: `giant-${idx}`,
      toolName: 'run_shell',
      output: `step-${idx}:${'X'.repeat(60_000)}`,
    }));

    const result = await service.compact({
      model: {} as any,
      userPrompt: 'finish build',
      steps: steps as any,
      contextWindow: 100_000,
      taskId: 'task-real-size',
    });

    expect(result.retainedSteps.length).toBeLessThanOrEqual(1);
    expect(snapshots.length).toBeGreaterThan(0);
  });
});
