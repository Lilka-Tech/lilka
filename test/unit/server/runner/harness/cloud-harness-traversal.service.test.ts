import { describe, expect, it } from 'bun:test';
import { CloudHarnessProgressPublisher } from '@/server/apps/coding-agents/runner/harness/kernel/cloud-harness-progress.publisher';
import { CloudHarnessTraversalService } from '@/server/apps/coding-agents/runner/harness/kernel/cloud-harness-traversal.service';

describe('CloudHarnessTraversalService', () => {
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
