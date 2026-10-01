import { describe, expect, it } from 'bun:test';
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { DomainToolSet, GenerateStreamParams } from '@/server/shared/types/message-generation.type';
import { formattedKnowledgeFixture } from '../../../../../../../utils/knowledge-context.fixture';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };
function modelFixture(outputs: unknown[] = [{ choice: 'finish' }], text = 'Done') {
  const requests: LanguageModelV3CallOptions[] = [];
  let index = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async (request) => {
      requests.push(request);
      const output = outputs[index++];
      if (output instanceof Error) throw output;
      if (output === undefined) throw new Error('Unexpected decision request');
      return { content: [{ type: 'text', text: JSON.stringify(output) }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] };
    },
    doStream: async (request) => {
      requests.push(request);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'response' });
            if (text) controller.enqueue({ type: 'text-delta', id: 'response', delta: text });
            controller.enqueue({ type: 'text-end', id: 'response' });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
            controller.close();
          },
        }),
      };
    },
  });
  return { model, requests };
}
function adapterFixture(model = modelFixture().model, tools: DomainToolSet = {}) {
  const logger = createPinoLoggerMock();
  const builds: Array<{ permissions: unknown; options: Record<string, unknown> }> = [];
  const resolver = { resolve: async (_id: string) => ({ skills: [], mcpIds: [], toolPermissions: [] }) };
  const port = { getModelInstance: () => model, getModelInstanceAsync: async (_config: unknown) => model };
  const adapter = new AiAdapter(
    logger as never,
    port as never,
    {
      buildToolSet: (_permissions: unknown, options: Record<string, unknown>) => {
        builds.push({ permissions: _permissions, options });
        return tools;
      },
    } as never,
    {} as never,
    {} as never,
    new AiStreamMapper(),
    new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
    new AiStreamLogRedactorService(),
    resolver as never,
    {} as never,
  );
  return { adapter, builds, resolver, port, logger };
}
const base = {
  agent: {
    id: 'agent-1',
    name: 'Agent',
    systemPrompt: 'Act as Lilka.',
    actionSurface: { maxActions: 8, maxSteps: 6, providerTimeoutMs: 1000, enabledProviders: ['tools'] },
  },
  userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
  parsedPrompt: [{ type: 'text', text: 'hello' }],
  history: [],
  model: { id: 'model-1', name: 'test-model' },
};
async function execute(adapter: AiAdapter, overrides: Record<string, unknown> = {}) {
  const stream = adapter.generateStream({ ...base, ...overrides } as unknown as GenerateStreamParams);
  const chunks = [];
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { chunks, result: next.value };
}

describe('AiAdapter Action Surface', () => {
  it('uses real SDK choice requests and produces a streamed response without exposing the tool universe', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model, {
      private_capability: { description: 'Do not expose until discovery', inputSchema: { type: 'object' }, execute: async () => ({ ok: true }) },
    });
    const { chunks, result } = await execute(fixture.adapter);
    expect(result.text).toBe('Done');
    expect(chunks.some((chunk) => chunk.type === 'action-surface')).toBe(true);
    expect(JSON.stringify(provider.requests[0])).not.toContain('private_capability');
    expect(provider.requests[0].tools).toBeUndefined();
  });

  it('preserves a structured provider error after fallback is exhausted', async () => {
    const failure = new Error('System message must be at the beginning.');
    await expect(execute(adapterFixture(modelFixture([failure]).model).adapter)).rejects.toThrow(failure.message);
  });

  it('falls back to the next configured model when the primary fails before a choice', async () => {
    const first = modelFixture([new Error('429 rate limit')]);
    const second = modelFixture();
    const fixture = adapterFixture(first.model);
    let calls = 0;
    fixture.port.getModelInstanceAsync = async () => (calls++ === 0 ? first.model : second.model);
    const { result } = await execute(fixture.adapter, { agent: { ...base.agent, fallbackModels: [{ id: 'fallback', name: 'fallback' }] } });
    expect(calls).toBe(2);
    expect(result.text).toBe('Done');
  });

  it('discovers, chooses and executes a generated field with immutable fixed arguments', async () => {
    const provider = modelFixture(
      [{ choice: 'tools:search' }, { choice: 'tools:execute:custom_echo' }, { value: 'verified' }, { choice: 'finish' }],
      'Final: verified',
    );
    const seen: unknown[] = [];
    const fixture = adapterFixture(provider.model, {
      custom_echo: {
        description: 'Echo a validated value',
        inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
        execute: async (args: unknown) => {
          seen.push(args);
          return { echo: 'verified' };
        },
      },
    });
    const { chunks, result } = await execute(fixture.adapter);
    expect(seen).toEqual([{ value: 'verified' }]);
    expect(chunks.some((chunk) => chunk.type === 'tool-result')).toBe(true);
    expect(result.text).toBe('Final: verified');
    expect(JSON.stringify(provider.requests[0])).not.toContain('tools:execute:custom_echo');
    expect(JSON.stringify(provider.requests[1])).toContain('tools:execute:custom_echo');
    expect(JSON.stringify(provider.requests[2])).toContain('selectedAction');
  });

  it('rejects an invented action without executing a capability', async () => {
    let executed = 0;
    const fixture = adapterFixture(modelFixture([{ choice: 'tools:execute:invented' }]).model, {
      echo: { inputSchema: { type: 'object' }, execute: async () => executed++ },
    });
    await expect(execute(fixture.adapter)).rejects.toThrow();
    expect(executed).toBe(0);
  });

  it('reports generated-field failures without executing malformed arguments', async () => {
    let executed = 0;
    const fixture = adapterFixture(modelFixture([{ choice: 'tools:search' }, { choice: 'tools:execute:echo' }, { text: 123 }, { choice: 'finish' }]).model, {
      echo: { inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, execute: async () => executed++ },
    });
    const { chunks } = await execute(fixture.adapter);
    expect(executed).toBe(0);
    expect(chunks.some((chunk) => chunk.type === 'tool-error')).toBe(true);
  });

  it('records execution failure and supplies it to the response request', async () => {
    const provider = modelFixture([{ choice: 'tools:search' }, { choice: 'tools:execute:broken' }, { choice: 'finish' }], 'The action failed.');
    const fixture = adapterFixture(provider.model, {
      broken: {
        inputSchema: { type: 'object' },
        execute: async () => {
          throw new Error('Permission denied');
        },
      },
    });
    const { chunks, result } = await execute(fixture.adapter);
    expect(chunks.some((chunk) => chunk.type === 'tool-error')).toBe(true);
    expect(result.text).toBe('The action failed.');
    expect(JSON.stringify(provider.requests.at(-1))).toContain('Permission denied');
  });

  it('passes active execution context to discovered subagent execution', async () => {
    const provider = modelFixture([
      { choice: 'tools:search' },
      { choice: 'tools:execute:spawn_subagent' },
      { prompt: 'read history', systemPrompt: 'scoped' },
      { choice: 'finish' },
    ]);
    const fixture = adapterFixture(provider.model, {
      spawn_subagent: {
        inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, systemPrompt: { type: 'string' } }, required: ['prompt', 'systemPrompt'] },
      },
    });
    const seen: Array<Record<string, unknown>> = [];
    Object.assign(fixture.adapter, {
      subagentExecutor: {
        executeSubagentStream: async function* (params: Record<string, unknown>) {
          seen.push(params);
          yield { type: 'subagent-start', subagentId: 'child' };
          return { text: 'child result' };
        },
      },
    });
    await execute(fixture.adapter, {
      projectId: 'active-project',
      conversationId: 'active-conversation',
      userProfileId: 'active-user',
      traceId: 'active-trace',
      generationRunId: 'active-run',
    });
    expect(seen).toHaveLength(1);
    expect(seen[0].executionContext).toMatchObject({
      projectId: 'active-project',
      conversationId: 'active-conversation',
      traceId: 'active-trace',
      generationRunId: 'active-run',
      currentDepth: 0,
    });
  });

  it('routes a discovered advisor action to its granted advisor identity', async () => {
    const provider = modelFixture([
      { choice: 'tools:search' },
      { choice: 'tools:execute:ask_advisor_researcher' },
      { question: 'How do I fix this?', context: 'stack trace' },
      { choice: 'finish' },
    ]);
    const fixture = adapterFixture(provider.model, {
      ask_advisor_researcher: {
        inputSchema: { type: 'object', properties: { question: { type: 'string' }, context: { type: 'string' } }, required: ['question', 'context'] },
      },
    });
    fixture.resolver.resolve = async () =>
      ({
        skills: [],
        mcpIds: [],
        toolPermissions: [{ kind: 'advisor', advisorAgentId: 'advisor-1', advisorAgent: { id: 'advisor-1', name: 'Researcher' } }],
      }) as never;
    const seen: Array<Record<string, unknown>> = [];
    Object.assign(fixture.adapter, {
      advisorExecutor: {
        consultAdvisorStream: async function* (params: Record<string, unknown>) {
          seen.push(params);
          yield { type: 'advisor-start', advisorSessionId: 'session' };
          return { text: 'advice' };
        },
      },
    });
    await execute(fixture.adapter);
    expect(seen).toHaveLength(1);
    expect(seen[0].advisorRef).toEqual({ id: 'advisor-1' });
    expect(seen[0].question).toBe('How do I fix this?');
  });

  it('required choice cannot finish before executing its handoff effect', async () => {
    const provider = modelFixture([{ choice: 'tools:search' }, { choice: 'tools:execute:send_task' }]);
    const fixture = adapterFixture(provider.model, {
      send_task: { inputSchema: { type: 'object' }, execute: async () => ({ success: true, transition: 'handoff', taskId: 'next-task' }) },
    });
    const { result } = await execute(fixture.adapter, { streamControls: { toolChoice: 'required' } });
    expect(result.finishReason).toBe('handoff');
    expect(provider.requests).toHaveLength(2);
    expect(JSON.stringify(provider.requests[0])).not.toContain('"id":"finish"');
  });

  it('delegated child publishes its selected materialized action and lets its caller execute it', async () => {
    const provider = modelFixture([{ choice: 'tools:search' }, { choice: 'tools:execute:spawn_subagent' }]);
    let executed = 0;
    const fixture = adapterFixture(provider.model);
    const { chunks, result } = await execute(fixture.adapter, {
      childExecution: {
        depth: 1,
        maxDepth: 3,
        maxToolSteps: 6,
        role: 'worker',
        parentAgentId: 'parent',
        childId: 'child',
        policySource: 'own',
        delegation: 'caller',
        ancestorDeniedEngines: [],
        buildTools: async () => ({ spawn_subagent: { inputSchema: { type: 'object' }, execute: async () => executed++ } }),
      },
    });
    expect(result.finishReason).toBe('delegated');
    expect(chunks.some((chunk) => chunk.type === 'tool-call' && chunk.toolName === 'spawn_subagent')).toBe(true);
    expect(executed).toBe(0);
    expect(provider.requests).toHaveLength(2);
  });

  it('builds executor capabilities without restoring optional model disclosure modes', async () => {
    const fixture = adapterFixture();
    await execute(fixture.adapter, {
      agent: {
        ...base.agent,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      },
    });
    expect(fixture.builds[0].options).toMatchObject({
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DISCOVERY,
    });
    expect(fixture.builds[0].options).not.toHaveProperty('cognitivePolicy');
  });

  it('separates model input and mandatory surface configuration from request metadata', async () => {
    const fixture = adapterFixture();
    let snapshot: Record<string, unknown> | undefined;
    const parts: Array<{ type: string; ref: string }> = [];
    await execute(fixture.adapter, {
      onContextReady: (value: Record<string, unknown>) => {
        snapshot = value;
      },
      onStreamPart: (part: { type: string }, ref: string) => {
        parts.push({ type: part.type, ref });
      },
    });
    expect(snapshot).toHaveProperty('modelInput');
    expect(snapshot).toHaveProperty('requestMetadata');
    expect(JSON.stringify(snapshot)).toContain('mandatory');
    expect(parts.some((part) => part.type === 'action-surface')).toBe(true);
    expect(parts.every((part) => part.ref.length > 0)).toBe(true);
  });

  it('keeps retrieved knowledge separate from the current user turn', async () => {
    const provider = modelFixture();
    await execute(adapterFixture(provider.model).adapter, { knowledgeContext: formattedKnowledgeFixture() });
    const prompt = provider.requests[0].prompt;
    expect(JSON.stringify(prompt)).toContain('sourceVersionId=version-1');
    expect(JSON.stringify(prompt)).not.toContain('PRIVATE SOURCE TITLE');
    expect(prompt.some((message) => message.role === 'user' && JSON.stringify(message.content).includes('hello'))).toBe(true);
  });

  it('omits unsupported sampling penalties and OpenAI reasoning options for Apple models', async () => {
    const provider = modelFixture();
    await execute(adapterFixture(provider.model).adapter, {
      agent: { ...base.agent, reasoningEffort: 0.5 },
      userSettings: { ...base.userSettings, defaultTopP: 0.9, defaultPresencePenalty: 0.1, defaultFrequencyPenalty: 0.2 },
      model: { id: 'apple', name: 'apple-foundationmodel', provider: { name: 'apple-intelligence' } },
    });
    expect(provider.requests[0].temperature).toBe(0.2);
    expect(provider.requests[0].topP).toBeUndefined();
    expect(provider.requests[0].presencePenalty).toBeUndefined();
    expect(provider.requests[0].frequencyPenalty).toBeUndefined();
    expect(provider.requests[0].providerOptions?.openai).toBeUndefined();
  });

  it('routes OAuth instructions through provider options without creating a system-role message', async () => {
    const provider = modelFixture();
    await execute(adapterFixture(provider.model).adapter, { model: { id: 'oauth', name: 'gpt-5.5', provider: { name: 'openai-account' } } });
    expect(provider.requests[0].prompt.some((message) => message.role === 'system')).toBe(false);
    expect(JSON.stringify(provider.requests[0].providerOptions)).toContain('Act as Lilka.');
  });

  it('aggregates decision and response usage through real SDK requests', async () => {
    const { result } = await execute(adapterFixture().adapter);
    expect(result.usage).toMatchObject({ inputTokens: 20, outputTokens: 8, totalTokens: 28 });
  });

  it('does not apply the wall-clock timeout to local model requests', async () => {
    const provider = modelFixture();
    const signal = new AbortController().signal;
    await execute(adapterFixture(provider.model).adapter, {
      abortSignal: signal,
      userSettings: { ...base.userSettings, defaultTimeout: 1 },
      model: { id: 'local', name: 'qwen', provider: { name: ProviderName.LMSTUDIO } },
    });
    expect(provider.requests[0].abortSignal).toBe(signal);
  });

  it('retains authorized child capabilities privately for Copilot Action Surface discovery', async () => {
    const fixture = adapterFixture();
    try {
      await execute(fixture.adapter, { model: { id: 'copilot', name: 'gpt', provider: { name: 'github-copilot-account' } } });
    } catch {
      /* Transport requires account fixture; catalog is built before it. */
    }
    expect(fixture.builds[0].options.subagentToolNames).toContain('spawn_subagent');
    expect(fixture.builds[0].options.advisorBindings).toEqual({});
  });
});
