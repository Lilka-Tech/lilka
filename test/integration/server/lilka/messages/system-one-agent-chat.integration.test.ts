import { afterEach, describe, expect, it } from 'bun:test';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('System One Agent Tool in normal chat', () => {
  it('selects a granted advisor, runs its child executor, observes the result and returns it', async () => {
    const requests: Array<{ questions: Record<string, { criteria: Record<string, string> }> }> = [];
    const choices = ['tool:ask_advisor_backend', 'value:0', 'result:first'];
    globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
      const request = JSON.parse(String(options?.body));
      requests.push(request);
      const question = Object.keys(request.questions)[0];
      const selected = choices.shift();
      const choice = selected === 'result:first' ? Object.keys(request.questions[question].criteria).find((id) => id.startsWith('result:')) : selected;
      return Response.json({ answers: { [question]: { type: 'choice', choice } } });
    }) as typeof fetch;
    const consultations: unknown[] = [];
    const adapter = new SystemOneChatAdapter(
      {
        resolve: async () => ({
          toolPermissions: [{ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: 'child-1', advisorAgent: { name: 'Backend' } }],
          skills: [],
        }),
      } as any,
      {
        buildToolSet: async () => ({
          ask_advisor_backend: {
            description: 'Ask Backend',
            inputSchema: {
              type: 'object',
              properties: { question: { type: 'string', default: 'Qual versão do NestJS?' } },
              required: ['question'],
              additionalProperties: false,
            },
          },
        }),
      } as any,
      {
        // biome-ignore lint/correctness/useYield: the child Agent fixture returns its terminal result.
        async *consultAdvisorStream(input: unknown) {
          consultations.push(input);
          return { text: 'NestJS 11' };
        },
      } as any,
      {} as any,
    );
    const stream = adapter.run({
      agent: { id: 'parent-1', defaultResponses: [] } as any,
      model: { name: 'jev-latest', provider: { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai' } } as any,
      userSettings: {} as any,
      userPrompt: 'Qual versão do NestJS?',
      systemPrompt: 'Use o Agent Backend',
      conversationId: 'conversation-1' as any,
      generationRunId: 'run-1' as any,
    });
    const events: Array<{ type: string }> = [];
    let next = await stream.next();
    while (!next.done) {
      events.push(next.value as { type: string });
      next = await stream.next();
    }
    expect(consultations).toHaveLength(1);
    expect(consultations[0]).toMatchObject({
      advisorRef: { id: 'child-1' },
      question: 'Qual versão do NestJS?',
      depth: 1,
      executionContext: { generationRunId: 'run-1' },
    });
    expect(events.map((event) => event.type)).toEqual(['tool-call', 'tool-result', 'text-delta', 'finish']);
    expect(next.value.providerMetadata.observations).toMatchObject([{ toolName: 'ask_advisor_backend', ok: true, result: { text: 'NestJS 11' } }]);
    expect(next.value.providerMetadata.terminal.source).toBe('tool_result');
    expect(next.value.text).toBe('{"text":"NestJS 11"}');
    expect(requests.map((request) => Object.keys(request.questions)[0])).toEqual(['next_action', 'argument:question', 'next_action']);
  });
});
