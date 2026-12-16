import { describe, expect, it, mock } from 'bun:test';
import { runCloudAgentStepWithTools } from '@/server/apps/coding-agents/runner/harness/kernel/cloud-harness-agent-step.runner';
import type { CloudHarnessProgressPublisher } from '@/server/apps/coding-agents/runner/harness/kernel/cloud-harness-progress.publisher';
import { CloudHarnessTraversalService } from '@/server/apps/coding-agents/runner/harness/kernel/cloud-harness-traversal.service';
import { evaluateQualityGate, parseSendTasksFromModelOutput } from '@/server/apps/coding-agents/runner/harness/kernel/engine';
import { executeHarnessAgencySequence } from '@/server/apps/coding-agents/runner/harness/kernel/engine/harness-traversal.engine';
import { snapshotToExecutableSteps } from '@/server/apps/coding-agents/runner/harness/kernel/engine/snapshot-to-steps';
import type { HarnessTraversalRuntime } from '@/server/apps/coding-agents/runner/harness/kernel/engine/types';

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

describe('runCloudAgentStepWithTools', () => {
  it('executes toolCalls across rounds and redacts secrets from follow-up prompts', async () => {
    const prompts: string[] = [];
    const tools = new Map([
      [
        'lookup',
        {
          call: async () => ({ token: 'secret-token', value: 'ok' }),
        },
      ],
    ]);
    const model = {
      generate: mock(async ({ prompt }: { prompt: string }) => {
        prompts.push(prompt);
        if (prompts.length === 1) {
          return { text: '{"toolCalls":[{"name":"lookup","input":{"id":"1"}}]}' };
        }
        return { text: 'Final answer without secrets' };
      }),
    };

    const result = await runCloudAgentStepWithTools({
      model,
      systemPrompt: 'system',
      promptInput: 'start',
      stepTools: tools,
      knownSecrets: ['secret-token'],
    });

    expect(result.output).toBe('Final answer without secrets');
    expect(prompts[1]).not.toContain('secret-token');
    expect(prompts[1]).toContain('[REDACTED]');
  });
});

describe('harness-kernel quality gate & send_task parser', () => {
  it('approves structured json review output', () => {
    const result = evaluateQualityGate('{"status":"approved","feedback":"looks good"}');
    expect(result.passed).toBe(true);
  });

  it('rejects outputs that explicitly say not approved', () => {
    const result = evaluateQualityGate('Review result: not approved because scope is incomplete.');
    expect(result.passed).toBe(false);
  });

  it('extracts sendTasks from fenced json', () => {
    const tasks = parseSendTasksFromModelOutput('Done.\n```json\n{"sendTasks":[{"instruction":"continue","targetStepId":"step-b"}]}\n```');
    expect(tasks).toEqual([{ instruction: 'continue', targetStepId: 'step-b', label: null }]);
  });
});

describe('harness-kernel agency traversal & CloudHarnessTraversalService', () => {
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

  it('executes agent snapshots through shared kernel traversal', async () => {
    const comments: string[] = [];
    const checkpoints: Array<{ stepId: string; payload: Record<string, unknown> }> = [];
    const traversal = new CloudHarnessTraversalService(
      {
        createSink: (_cloudRunId, emit) => async (event) => {
          await emit?.(event.type, event.payload);
          if (event.type === 'step.completed' && typeof event.payload.output === 'string') {
            comments.push(event.payload.output);
          }
        },
        publishStepStart: async () => {},
        publishStepComplete: async (sink, step, attempt, output) => {
          await sink({ type: 'step.completed', stepId: step.id, attempt, payload: { output, outputBytes: output.length, usage: {} } });
        },
        publishStepFailed: async () => {},
        publishQualityGateResult: async () => {},
      } as unknown as CloudHarnessProgressPublisher,
      {
        save: async (input) => {
          checkpoints.push({ stepId: input.stepId, payload: input.payload });
          return { id: 'cp-1', ...input } as never;
        },
      } as never,
    );

    const result = await traversal.execute({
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
      taskId: 'task-1',
      cloudRunId: 'run-1',
      projectId: 'project-1',
      agencyId: 'agency-1',
      sessionId: 'session-1',
    });

    expect(result.output).toBe('Disk usage exceeded threshold on host-a');
    expect(result.trace).toHaveLength(1);
    expect(comments).toContain('Disk usage exceeded threshold on host-a');
    expect(checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(checkpoints.some((checkpoint) => checkpoint.payload.output === 'Disk usage exceeded threshold on host-a')).toBe(true);
  });
});
