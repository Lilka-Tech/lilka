import { describe, expect, it } from 'bun:test';
import { traverseHarnessSnapshot } from '@/server/runner/harness/domain/services/cloud-harness-runtime.service';

describe('traverseHarnessSnapshot', () => {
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
