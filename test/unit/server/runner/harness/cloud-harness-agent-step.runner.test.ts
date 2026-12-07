import { describe, expect, it, mock } from 'bun:test';
import { runCloudAgentStepWithTools } from '@/server/apps/coding-agents/runner/harness/kernel/cloud-harness-agent-step.runner';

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
