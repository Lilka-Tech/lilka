import { describe, expect, it } from 'bun:test';
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { jsonSchema } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { A2uiResponseStreamService } from '@/server/lilka/messages/domain/services/a2ui-response-stream.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import type { DomainToolSet, GenerateStreamParams } from '@/server/shared/types/message-generation.type';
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
        return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, { ...tool, inputSchema: jsonSchema(tool.inputSchema as never) }]));
      },
    } as never,
    {} as never,
    {} as never,
    new AiStreamMapper(),
    new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
    new AiStreamLogRedactorService(),
    resolver as never,
    {} as never,
    new A2uiResponseStreamService(new A2uiMessageValidationService()),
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

describe('AiAdapter System 2 direct capabilities', () => {
  it('streams prose without injecting an Action Surface or making a choice request', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model, { status: { description: 'Read status', inputSchema: { type: 'object' }, execute: async () => 'ok' } });
    const { chunks, result } = await execute(fixture.adapter);
    expect(result.text).toBe('Done');
    expect(chunks.some((chunk) => chunk.type === 'action-surface')).toBe(false);
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0].tools?.map((tool) => tool.name)).toContain('status');
    expect(JSON.stringify(provider.requests[0].prompt)).not.toContain('mandatory Action Surface');
  });
  it('executes a schema-validated SDK tool call and streams the subsequent answer', async () => {
    const provider = modelFixture();
    let step = 0;
    const responseStream = provider.model.doStream;
    provider.model.doStream = async (request) => {
      if (step++ > 0) return responseStream(request);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'tool-call', toolCallId: 'call-1', toolName: 'echo', input: JSON.stringify({ text: 'verified' }) });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
            controller.close();
          },
        }),
      };
    };
    const inputs: unknown[] = [];
    const fixture = adapterFixture(provider.model, {
      echo: {
        inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
        execute: async (input) => {
          inputs.push(input);
          return 'verified';
        },
      },
    });
    const { result, chunks } = await execute(fixture.adapter);
    expect(inputs).toEqual([{ text: 'verified' }]);
    expect(chunks.some((chunk) => chunk.type === 'tool-result')).toBe(true);
    expect(result.text).toBe('Done');
    expect(step).toBe(2);
  });
  it('streams a tool executor async iterable and keeps its terminal value as the tool result', async () => {
    const provider = modelFixture();
    let step = 0;
    const responseStream = provider.model.doStream;
    provider.model.doStream = async (request) => {
      if (step++ > 0) return responseStream(request);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'tool-call', toolCallId: 'stream-1', toolName: 'streamer', input: '{}' });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
            controller.close();
          },
        }),
      };
    };
    const fixture = adapterFixture(provider.model, {
      streamer: {
        inputSchema: { type: 'object', properties: {} },
        execute: async function* () {
          yield { progress: 1 };
          yield { progress: 2 };
          yield { final: 'done' };
        },
      },
    });
    const { chunks } = await execute(fixture.adapter);
    const outputs = chunks.filter((chunk) => chunk.type === 'tool-result').map((chunk) => JSON.stringify((chunk as { output?: unknown }).output));
    expect(outputs.some((output) => output.includes('progress'))).toBe(true);
    expect(outputs.some((output) => output.includes('done'))).toBe(true);
  });
  it('re-emits code-mode events and stores them once under the execute call', async () => {
    const provider = modelFixture();
    let step = 0;
    const responseStream = provider.model.doStream;
    provider.model.doStream = async (request) => {
      if (step++ > 0) return responseStream(request);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'tool-call', toolCallId: 'cm-1', toolName: 'execute', input: '{}' });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
            controller.close();
          },
        }),
      };
    };
    const fixture = adapterFixture(provider.model, {
      execute: {
        inputSchema: { type: 'object', properties: {} },
        execute: async function* () {
          yield { codeModeEvent: { type: 'code-mode-tool-call', toolCallId: 'code-1', toolName: 'file_read', input: { path: 'a' } } };
          yield { codeModeEvent: { type: 'code-mode-tool-result', toolCallId: 'code-1', toolName: 'file_read', output: { text: 'hi' }, status: 'done' } };
          yield 'final value';
        },
      },
    });
    const { chunks, result } = await execute(fixture.adapter);
    const events = chunks.filter((chunk) => String(chunk.type).startsWith('code-mode-'));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: 'code-mode-tool-call', parentToolCallId: 'cm-1' });
    const terminal = chunks.filter((chunk) => chunk.type === 'tool-result' && (chunk as { toolName?: string }).toolName === 'execute');
    expect(terminal).toHaveLength(1);
    expect((terminal[0] as { output?: unknown }).output).toBe('final value');
    expect(result.streamParts.filter((part) => String(part.type).startsWith('code-mode-'))).toHaveLength(2);
  });
  it('preserves conversation delivery metadata when message_subagent runs through execute_tool', async () => {
    const provider = modelFixture();
    let step = 0;
    const responseStream = provider.model.doStream;
    provider.model.doStream = async (request) => {
      if (step++ > 0) return responseStream(request);
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({
              type: 'tool-call',
              toolCallId: 'send-1',
              toolName: 'execute_tool',
              input: JSON.stringify({ name: 'message_subagent', arguments: { subagentId: 'child-1', message: 'Investigate' } }),
            });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
            controller.close();
          },
        }),
      };
    };
    const conversationMessage = {
      sourceConversationId: 'parent-1',
      sourceConversationTitle: 'Parent',
      targetConversationId: 'child-1',
      targetConversationTitle: 'Child',
      message: 'Investigate',
    };
    const fixture = adapterFixture(provider.model, {
      execute_tool: {
        inputSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, arguments: { type: 'object' } },
          required: ['name'],
        },
        execute: async () => ({ text: 'Child reply', conversationMessage }),
      },
    });
    const { chunks, result } = await execute(fixture.adapter);
    // The delivery metadata stays in the correlated execute_tool result the client unwraps.
    expect(chunks).toContainEqual(
      expect.objectContaining({ type: 'tool-result', toolName: 'execute_tool', output: { text: 'Child reply', conversationMessage } }),
    );
    expect(result.text).toContain('[Subagent result]: Child reply');
    expect(step).toBe(2);
  });
  it('normalizes stored capability modes to progressive delivery at build time', async () => {
    const fixture = adapterFixture();
    await execute(fixture.adapter, {
      agent: {
        ...base.agent,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      },
    });
    expect(fixture.builds[0].options).toMatchObject({ toolUseMode: 'progressive', skillUseMode: 'progressive', mcpUseMode: 'progressive' });
  });
  it('records supplied tools separately from the model prose and omits Action Surface metadata', async () => {
    const fixture = adapterFixture(undefined, { status: { inputSchema: { type: 'object' } } });
    let snapshot: any;
    await execute(fixture.adapter, {
      onContextReady: (value: unknown) => {
        snapshot = value;
      },
    });
    expect(snapshot.modelInput.tools[0].name).toBe('status');
    expect(snapshot.modelInput.actionSurface).toBeUndefined();
    expect(snapshot.requestMetadata.actionSurface).toBeUndefined();
    expect(JSON.stringify(snapshot.modelInput.instructionContexts)).toContain('Tools (discovery): status');
  });
  it('sends attached skill names and direct skill instructions in provider context', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model);
    fixture.resolver.resolve = async () => ({
      skills: [{ id: 'skill-1', name: 'Review', description: 'Review code carefully', files: [] }] as never,
      mcpIds: [],
      toolPermissions: [],
    });
    await execute(fixture.adapter, { agent: { ...base.agent, skillUseMode: AgentCapabilityMode.DISCOVERY } });
    expect(JSON.stringify(provider.requests[0].prompt)).toContain('Skills (discovery): Review');
  });
  it('preserves provider errors emitted during streaming', async () => {
    const provider = modelFixture();
    provider.model.doStream = async () => {
      throw new Error('Provider unavailable');
    };
    await expect(execute(adapterFixture(provider.model).adapter)).rejects.toThrow('Provider unavailable');
  });
});

describe('learned domain skill before SDK work', () => {
  it('reads the matching procedure into the actual model request before streaming', async () => {
    const fixture = modelFixture();
    const { adapter, resolver } = adapterFixture(fixture.model);
    resolver.resolve = async () => ({
      toolPermissions: [],
      mcpIds: [],
      skills: [
        {
          id: 'cds-skill',
          name: 'CDS publication',
          description: 'Project publication procedure',
          files: [
            {
              path: 'manifest.json',
              content: JSON.stringify({
                learning: { version: 1, enabled: true, domain: 'CDS/DGO', triggers: ['publicar CDS'], excludes: ['só explicar'], priority: 1 },
              }),
            },
            { path: 'SKILL.md', content: 'Verify the published page before reporting success. This skill was read before model execution.' },
          ],
        },
      ] as never,
    });
    await execute(adapter, {
      agent: { ...base.agent, skillUseMode: AgentCapabilityMode.DISCOVERY, injectSkillMarkdown: false },
      parsedPrompt: [{ type: 'text', text: 'Quero publicar CDS' }],
    });
    expect(fixture.requests.length).toBeGreaterThan(0);
    expect(JSON.stringify(fixture.requests[0].prompt)).toContain('Skills (discovery): CDS publication');
  });
});

it('progressive model discovery preserves delivery identities and explicit retries without resetting ancestry', async () => {
  const fixture = adapterFixture();
  const calls: any[] = [];
  (fixture.adapter as any).moduleRef = {
    get: () => ({
      dispatch: async (input: any) => {
        calls.push(input);
        return { text: 'received' };
      },
    }),
  };
  const discovery = (generationRunId: string) =>
    (fixture.adapter as any).buildSubagentDiscovery(base.agent, base.model, base.userSettings, undefined, undefined, undefined, {
      conversationId: 'parent',
      generationRunId,
      currentDepth: 1,
      maxDepth: 3,
      ancestorDeniedEngines: [{ kind: 'model', id: 'denied' }],
    });
  await discovery('one').executeSubagent('message_subagent', { subagentId: 'child', message: 'Same' });
  await discovery('one').executeSubagent('message_subagent', { subagentId: 'child', message: 'Same' });
  await discovery('two').executeSubagent('message_subagent', { subagentId: 'child', message: 'Same' });
  await discovery('two').executeSubagent('message_subagent', { subagentId: 'child', message: 'Same', operationId: 'original', retryFailed: true });
  expect(calls[0].operationId).toBe(calls[1].operationId);
  expect(calls[2].operationId).not.toBe(calls[0].operationId);
  expect(calls[3]).toMatchObject({
    operationId: 'original',
    retryFailed: true,
    executionContext: { currentDepth: 2, maxDepth: 3, ancestorDeniedEngines: [{ kind: 'model', id: 'denied' }] },
  });
});
