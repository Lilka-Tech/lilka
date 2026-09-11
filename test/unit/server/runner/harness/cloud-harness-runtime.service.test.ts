import { describe, expect, it } from 'bun:test';
import { evaluateQualityGate, parseSendTasksFromModelOutput } from '@/server/shared/harness-kernel';
import { executeHarnessAgencySequence } from '@/server/shared/harness-kernel/harness-traversal.engine';
import { snapshotToExecutableSteps } from '@/server/shared/harness-kernel/snapshot-to-steps';
import type { HarnessTraversalRuntime } from '@/server/shared/harness-kernel/types';
import { traverseHarnessSnapshot } from '@/server/runner/harness/domain/services/cloud-harness-runtime.service';

function createTestRuntime(input: string): HarnessTraversalRuntime {
  return {
    taskId: 'task-1',
    cloudRunId: 'run-1',
    input,
    originalInput: input,
    collaborationProtocolVersion: 3,
    abortSignal: new AbortController().signal,
    usage: { tokensIn: 0, tokensOut: 0, costUsd: null },
    attemptsByStep: new Map(),
    stepExecutions: [],
    completedStepIds: new Set(),
    agencyStack: ['agency-1'],
    invocationPath: [{ agencyId: 'agency-1' }],
    persist: async () => {},
  };
}

describe('harness-kernel quality gate', () => {
  it('approves structured json review output', () => {
    const result = evaluateQualityGate('{"status":"approved","feedback":"looks good"}');
    expect(result.passed).toBe(true);
  });
});

describe('harness-kernel send_task parser', () => {
  it('extracts sendTasks from fenced json', () => {
    const tasks = parseSendTasksFromModelOutput(
      'Done.\n```json\n{"sendTasks":[{"instruction":"continue","targetStepId":"step-b"}]}\n```',
    );
    expect(tasks).toEqual([{ instruction: 'continue', targetStepId: 'step-b', label: null }]);
  });
});

describe('harness-kernel agency traversal', () => {
  it('routes via send_task and reaches final step', async () => {
    const snapshot = {
      kind: 'agency' as const,
      systemPrompt: 'Agency',
      entryStepId: 'step-a',
      steps: [
        { id: 'step-a', prompt: 'Work', allowedNextStepIds: ['step-b'] },
        { id: 'step-b', prompt: 'Finalize', allowedNextStepIds: ['final'], stepKind: 'normal' as const },
        { id: 'final', prompt: 'Done', stepKind: 'final' as const, allowedNextStepIds: [] },
        { id: 'fail', prompt: 'Fail', stepKind: 'fail' as const, allowedNextStepIds: [] },
      ],
    };
    const steps = snapshotToExecutableSteps(snapshot, 'agency-1');
    const runtime = createTestRuntime('input');
    const result = await executeHarnessAgencySequence({
      runtime,
      steps,
      initialInput: 'input',
      systemPrompt: snapshot.systemPrompt,
      entryStepId: 'step-a',
      executeAgentStep: async ({ step }) => {
        if (step.id === 'step-a') {
          return {
            output: '{"sendTasks":[{"instruction":"handoff","targetStepId":"step-b"}]}',
            sendTasks: [{ instruction: 'handoff', targetStepId: 'step-b' }],
          };
        }
        return {
          output: '{"sendTasks":[{"instruction":"done","targetStepId":"final","label":"concluído"}]}',
          sendTasks: [{ instruction: 'done', targetStepId: 'final', label: 'concluído' }],
        };
      },
    });
    expect(result.taskOutcome?.label).toBe('concluído');
    expect(result.output).toBe('done');
  });
});

describe('traverseHarnessSnapshot (deprecated)', () => {
  it('executes a single-step agent snapshot with model output', async () => {
    const comments: string[] = [];
    const result = await traverseHarnessSnapshot({
      snapshot: {
        kind: 'agent',
        systemPrompt: 'You are a triage agent',
        steps: [{ id: 'agent:triage', prompt: 'Summarize the alert' }],
      },
      input: { alert: 'disk full' },
      model: {
        generate: async () => ({ text: 'Disk usage exceeded threshold on host-a', usage: { prompt_tokens: 10, completion_tokens: 5 } }),
      },
      tools: new Map(),
      emit: async (_type, payload) => {
        if (typeof payload.output === 'string') comments.push(payload.output);
      },
    });
    expect(result.output).toBe('Disk usage exceeded threshold on host-a');
    expect(result.trace).toHaveLength(1);
    expect(comments).toEqual(['Disk usage exceeded threshold on host-a']);
  });
});
