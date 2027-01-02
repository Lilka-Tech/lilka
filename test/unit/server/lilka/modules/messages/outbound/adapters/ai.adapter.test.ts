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
  it('intersects live grants with the station before building native tools and prompt blocks', async () => {
    const provider = modelFixture();
    const { adapter, resolver, builds } = adapterFixture(provider.model);
    const read = { kind: 'tool', tool: { name: 'file_read' } };
    resolver.resolve = async () => ({
      skills: ['Review', 'Produce'].map((name) => ({ id: name, name, description: name, files: [{ path: 'SKILL.md', content: `${name}_BODY` }] })) as never,
      toolPermissions: [read, { kind: 'tool', tool: { name: 'file_write' } }, { kind: 'mcp', mcp: { name: 'publisher' } }] as never,
      mcpIds: [],
    });
    const stationHarness = { toolNames: ['file_read', 'absent_tool'], skillNames: ['Review'], mcpNames: [] };
    await execute(adapter, { stationHarness, agent: { ...base.agent, injectSkillMarkdown: true } });
    expect(builds[0].permissions).toEqual([read]);
    expect(builds[0].options.stationHarness).toEqual(stationHarness);
    const prompt = JSON.stringify(provider.requests[0].prompt);
    expect(prompt).toContain('Review_BODY');
    expect(prompt).not.toContain('Produce_BODY');
    expect(prompt).not.toContain('publisher');
    expect(prompt).not.toContain('absent_tool');
  });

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
  it('re-emits code-mode events and stores them once under execute_tools({ code_mode: true })', async () => {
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
              toolCallId: 'cm-tools-1',
              toolName: 'execute_tools',
              input: JSON.stringify({ code_mode: true, code: 'return await tools.file_read({ path: "a" });' }),
            });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
            controller.close();
          },
        }),
      };
    };
    const fixture = adapterFixture(provider.model, {
      execute_tools: {
        inputSchema: { type: 'object', properties: { code_mode: { type: 'boolean' }, code: { type: 'string' } } },
        execute: async function* () {
          yield { codeModeEvent: { type: 'code-mode-tool-call', toolCallId: 'code-1', toolName: 'file_read', input: { path: 'a' } } };
          yield { codeModeEvent: { type: 'code-mode-tool-result', toolCallId: 'code-1', toolName: 'file_read', output: { text: 'hi' }, status: 'done' } };
          yield 'final code-mode value';
        },
      },
    });
    const { chunks, result } = await execute(fixture.adapter);
    const events = chunks.filter((chunk) => String(chunk.type).startsWith('code-mode-'));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: 'code-mode-tool-call', parentToolCallId: 'cm-tools-1' });
    const terminal = chunks.filter((chunk) => chunk.type === 'tool-result' && (chunk as { toolName?: string }).toolName === 'execute_tools');
    expect(terminal).toHaveLength(1);
    expect((terminal[0] as { output?: unknown }).output).toBe('final code-mode value');
    expect(result.streamParts.filter((part) => String(part.type).startsWith('code-mode-'))).toHaveLength(2);
  });

  it('deduplicates preliminary create_task line-run terminal events (finished/failed) while preserving progress updates', async () => {
    for (const terminalAction of ['finished', 'failed'] as const) {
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
                toolCallId: `run-line-${terminalAction}`,
                toolName: 'execute_tools',
                input: JSON.stringify({ name: 'create_task', args: { lineId: 'line-1', input: 'Build feature' } }),
              });
              controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
              controller.close();
            },
          }),
        };
      };
      const fixture = adapterFixture(provider.model, {
        execute_tools: {
          inputSchema: { type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } } },
          execute: async function* () {
            yield { entity: 'line_run', action: 'progress', taskId: 'task-1', status: 'running', stepName: 'Implementer' };
            yield {
              success: terminalAction === 'finished',
              entity: 'line_run',
              action: terminalAction,
              taskId: 'task-1',
              status: terminalAction === 'finished' ? 'completed' : 'failed',
              output: `line ${terminalAction}`,
            };
          },
        },
      });
      const { chunks, result } = await execute(fixture.adapter);
      const toolResults = chunks.filter((chunk) => chunk.type === 'tool-result' && (chunk as { toolName?: string }).toolName === 'execute_tools');
      const progressChunks = toolResults.filter((chunk) => ((chunk as { output?: { action?: string } }).output ?? {}).action === 'progress');
      const terminalChunks = toolResults.filter((chunk) => ((chunk as { output?: { action?: string } }).output ?? {}).action === terminalAction);
      expect(progressChunks).toHaveLength(1);
      expect(terminalChunks).toHaveLength(1);
      const persistedTerminals = result.streamParts.filter(
        (part) => part.type === 'tool-result' && ((part as { output?: { action?: string } }).output ?? {}).action === terminalAction,
      );
      expect(persistedTerminals).toHaveLength(1);
    }
  });

  it('preserves conversation delivery metadata when message_subagent runs through execute_tools', async () => {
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
              toolCallId: 'send-2',
              toolName: 'execute_tools',
              input: JSON.stringify({ name: 'message_subagent', args: { subagentId: 'child-1', message: 'Investigate' } }),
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
      execute_tools: {
        inputSchema: { type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } } },
        execute: async () => ({ text: 'Child reply via execute_tools', conversationMessage }),
      },
    });
    const { chunks, result } = await execute(fixture.adapter);
    expect(chunks).toContainEqual(
      expect.objectContaining({ type: 'tool-result', toolName: 'execute_tools', output: { text: 'Child reply via execute_tools', conversationMessage } }),
    );
    expect(result.text).toContain('[Subagent result]: Child reply via execute_tools');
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
    expect(JSON.stringify(snapshot.modelInput.instructionContexts)).toContain('Tools (direct): status');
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
    expect(JSON.stringify(fixture.requests[0].prompt)).toContain('Verify the published page before reporting success.');
  });

  it('injects SKILL.md content directly when injectSkillMarkdown is enabled and reports Skills (direct)', async () => {
    const fixture = modelFixture();
    const { adapter, resolver } = adapterFixture(fixture.model);
    resolver.resolve = async () => ({
      toolPermissions: [],
      mcpIds: [],
      skills: [
        {
          id: 'meta-skill',
          name: 'lilka-meta',
          description: 'Meta workflow',
          files: [{ path: 'SKILL.md', content: 'FOLLOW_EXACT_INJECTED_PROCEDURE' }],
        },
      ] as never,
    });
    await execute(adapter, {
      agent: { ...base.agent, injectSkillMarkdown: true },
    });
    const promptText = JSON.stringify(fixture.requests[0].prompt);
    expect(promptText).toContain('Skills (direct): lilka-meta');
    expect(promptText).toContain('FOLLOW_EXACT_INJECTED_PROCEDURE');
  });

  it('omits A2UI generative instructions in headless CLI mode and when agent.generativeUiEnabled is false', async () => {
    const previousHeadless = process.env.LILKA_HEADLESS;
    try {
      delete process.env.LILKA_HEADLESS;
      const defaultProvider = modelFixture();
      await execute(adapterFixture(defaultProvider.model).adapter, {
        agent: { ...base.agent, generativeUiEnabled: true },
      });
      expect(JSON.stringify(defaultProvider.requests[0].prompt)).toContain('A2UI');

      const disabledProvider = modelFixture();
      await execute(adapterFixture(disabledProvider.model).adapter, {
        agent: { ...base.agent, generativeUiEnabled: false },
      });
      expect(JSON.stringify(disabledProvider.requests[0].prompt)).not.toContain('A2UI');

      process.env.LILKA_HEADLESS = 'true';
      const headlessProvider = modelFixture();
      await execute(adapterFixture(headlessProvider.model).adapter, {
        agent: { ...base.agent, generativeUiEnabled: true },
      });
      expect(JSON.stringify(headlessProvider.requests[0].prompt)).not.toContain('A2UI');
    } finally {
      if (previousHeadless === undefined) delete process.env.LILKA_HEADLESS;
      else process.env.LILKA_HEADLESS = previousHeadless;
    }
  });

  it('places static attached SKILL.md and A2UI instructions before dynamic operational (<line_context>), memory, session, and conversation blocks for KV-cache prefix stability', async () => {
    const previousHeadless = process.env.LILKA_HEADLESS;
    try {
      delete process.env.LILKA_HEADLESS;
      const runAttempt = async (attemptLabel: string) => {
        const provider = modelFixture();
        const fixture = adapterFixture(provider.model);
        fixture.resolver.resolve = async () => ({
          skills: [
            {
              id: 'station-skill-1',
              name: 'Lilka Station Implementer',
              description: 'Work station protocol',
              files: [{ path: 'SKILL.md', content: 'STATIC_SKILL_PREFIX_MARKER' }],
            },
          ] as never,
          mcpIds: [],
          toolPermissions: [],
        });
        await execute(fixture.adapter, {
          agent: { ...base.agent, injectSkillMarkdown: true, generativeUiEnabled: true },
          agencyContext: `<line_context>\nCurrent station: Implementer (attempt: ${attemptLabel})\n</line_context>`,
          memoryContext: {
            userMemory: { scopeType: 'user', scopeId: 'u1', entries: [{ id: 'm1', title: 'Pref', content: 'USER_MEMORY_MARKER' }] },
            projectMemory: { scopeType: 'project', scopeId: 'p1', entries: [{ id: 'm2', title: 'Rule', content: 'PROJECT_MEMORY_MARKER' }] },
          },
          sessionContext: 'PROJECT_INSTRUCTIONS_MARKER',
          conversationContext: 'CONVERSATION_CONTEXT_MARKER',
        });
        return JSON.stringify(provider.requests[0].prompt);
      };

      const attempt1 = await runAttempt('1/2');
      const attempt2 = await runAttempt('2/2');

      const skillIndex = attempt1.indexOf('STATIC_SKILL_PREFIX_MARKER');
      const a2uiIndex = attempt1.indexOf('A2UI');
      const operationalIndex = attempt1.indexOf('<line_context>');
      const userMemIndex = attempt1.indexOf('USER_MEMORY_MARKER');
      const projectMemIndex = attempt1.indexOf('PROJECT_MEMORY_MARKER');
      const sessionIndex = attempt1.indexOf('PROJECT_INSTRUCTIONS_MARKER');
      const convIndex = attempt1.indexOf('CONVERSATION_CONTEXT_MARKER');

      expect(skillIndex).toBeGreaterThan(-1);
      expect(a2uiIndex).toBeGreaterThan(-1);
      expect(operationalIndex).toBeGreaterThan(-1);
      expect(skillIndex).toBeLessThan(a2uiIndex);
      expect(a2uiIndex).toBeLessThan(operationalIndex);
      expect(operationalIndex).toBeLessThan(userMemIndex);
      expect(operationalIndex).toBeLessThan(projectMemIndex);
      expect(operationalIndex).toBeLessThan(sessionIndex);
      expect(operationalIndex).toBeLessThan(convIndex);
      expect(attempt1).not.toContain('An ACP provider may also supply its own tools independently');

      // Immutable prefix up to dynamic <line_context> is byte-identical across retries!
      expect(attempt1.slice(0, operationalIndex)).toBe(attempt2.slice(0, attempt2.indexOf('<line_context>')));
    } finally {
      if (previousHeadless === undefined) delete process.env.LILKA_HEADLESS;
      else process.env.LILKA_HEADLESS = previousHeadless;
    }
  });

  it('falls back to the next model on generic network timeouts while honoring real aborts', async () => {
    const primary = modelFixture().model;
    primary.doStream = async () => {
      throw new Error('Upstream socket timed out while connecting');
    };
    const fallback = modelFixture(undefined, 'Recovered on fallback');
    let callCount = 0;
    const { adapter, port } = adapterFixture(primary);
    port.getModelInstanceAsync = async () => (callCount++ === 0 ? primary : fallback.model);

    const { result } = await execute(adapter, {
      agent: { ...base.agent, fallbackModels: [{ id: 'model-2', name: 'fallback-model' }] },
    });
    expect(result.text).toBe('Recovered on fallback');
    expect(callCount).toBe(2);

    const abortController = new AbortController();
    abortController.abort(new DOMException('Cancelled by user', 'AbortError'));
    let abortFallbackCalls = 0;
    port.getModelInstanceAsync = async () => {
      abortFallbackCalls += 1;
      return primary;
    };
    await expect(
      execute(adapter, {
        agent: { ...base.agent, fallbackModels: [{ id: 'model-2', name: 'fallback-model' }] },
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow();
    expect(abortFallbackCalls).toBe(1);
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

describe('AiAdapter continuation handoff turn-alternation ordering', () => {
  function assertEveryToolCallFollowsUserOrTool(messages: Array<{ role: string; content: unknown }>): void {
    expect(messages[0]?.role).toBe('user');
    for (let index = 0; index < messages.length; index += 1) {
      const msg = messages[index];
      const hasToolCall = Array.isArray(msg.content) && msg.content.some((part) => (part as { type?: string }).type === 'tool-call');
      if (!hasToolCall) continue;
      expect(index).toBeGreaterThan(0);
      expect(['user', 'tool']).toContain(messages[index - 1]?.role);
    }
  }

  it('places current user prompt before Turn-1 handoff replay and appends continuation user turn', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model);
    const handoffAssistant = {
      id: 'handoff:gemini-2.5-flash',
      role: 'assistant',
      content: '',
      output: '',
      streamParts: [
        { type: 'tool-call', toolCallId: 'call-1', toolName: 'file_read', input: { path: 'src/app.ts' } },
        { type: 'tool-result', toolCallId: 'call-1', toolName: 'file_read', output: 'export const ok = true;' },
        { type: 'tool-call', toolCallId: 'call-orphan', toolName: 'run_shell', input: { command: 'bun test' } },
      ],
    };

    await execute(fixture.adapter, {
      parsedPrompt: [{ type: 'text', text: 'Fix the failing test' }],
      history: [handoffAssistant],
    });

    const sent = provider.requests[0].prompt.filter((msg) => msg.role !== 'system');
    expect(sent.map((msg) => msg.role)).toEqual(['user', 'assistant', 'tool', 'user']);
    expect(JSON.stringify(sent[0].content)).toContain('Fix the failing test');
    expect(JSON.stringify(sent[1].content)).toContain('call-1');
    expect(JSON.stringify(sent[1].content)).not.toContain('call-orphan');
    expect(JSON.stringify(sent[2].content)).toContain('call-1');
    expect(JSON.stringify(sent[3].content)).toContain('Continue from the interrupted attempt above and finish the request.');
    assertEveryToolCallFollowsUserOrTool(sent);
  });

  it('preserves prior turns before current user prompt and Turn-2+ handoff replay', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model);
    const priorUser = { id: 'msg-1', role: 'user', content: 'Inspect repo layout' };
    const priorAssistant = { id: 'msg-2', role: 'assistant', content: 'Repo has src and test.', output: 'Repo has src and test.' };
    const handoffAssistant = {
      id: 'handoff:gemini-2.5-flash',
      role: 'assistant',
      content: '',
      output: '',
      streamParts: [
        { type: 'tool-call', toolCallId: 'call-2', toolName: 'file_read', input: { path: 'package.json' } },
        { type: 'tool-result', toolCallId: 'call-2', toolName: 'file_read', output: '{"name":"lilka"}' },
      ],
    };

    await execute(fixture.adapter, {
      parsedPrompt: [{ type: 'text', text: 'Update package script' }],
      history: [priorUser, priorAssistant, handoffAssistant],
    });

    const sent = provider.requests[0].prompt.filter((msg) => msg.role !== 'system');
    expect(sent.map((msg) => msg.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'tool', 'user']);
    expect(JSON.stringify(sent[0].content)).toContain('Inspect repo layout');
    expect(JSON.stringify(sent[1].content)).toContain('Repo has src and test.');
    expect(JSON.stringify(sent[2].content)).toContain('Update package script');
    expect(JSON.stringify(sent[3].content)).toContain('call-2');
    expect(JSON.stringify(sent[4].content)).toContain('call-2');
    expect(JSON.stringify(sent[5].content)).toContain('Continue from the interrupted attempt above and finish the request.');
    assertEveryToolCallFollowsUserOrTool(sent);
  });

  it('omits empty continuation replay when handoff only contains an unmatched tool-call', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model);
    const orphanOnlyHandoff = {
      id: 'handoff:gemini-2.5-flash',
      role: 'assistant',
      content: '',
      output: '',
      streamParts: [{ type: 'tool-call', toolCallId: 'call-dangling', toolName: 'run_shell', input: { command: 'ls' } }],
    };

    await execute(fixture.adapter, {
      parsedPrompt: [{ type: 'text', text: 'Run checks' }],
      history: [orphanOnlyHandoff],
    });

    const sent = provider.requests[0].prompt.filter((msg) => msg.role !== 'system');
    expect(sent.map((msg) => msg.role)).toEqual(['user']);
    expect(JSON.stringify(sent[0].content)).toContain('Run checks');
  });
});

describe('AiAdapter buildProviderOptions Google thinking stream', () => {
  it('enables google.thinkingConfig.includeThoughts for Gemini 2.5+ and 3+ on Google providers', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model);
    const build = (model: Record<string, unknown>) => (fixture.adapter as any).buildProviderOptions(model);

    expect(build({ name: 'gemini-3-flash-preview', provider: { name: 'google' } })).toEqual({
      providerOptions: { google: { thinkingConfig: { includeThoughts: true } } },
    });
    expect(build({ name: 'gemini-2.5-pro', provider: { name: 'google' } })).toEqual({
      providerOptions: { google: { thinkingConfig: { includeThoughts: true } } },
    });
    expect(build({ name: 'gemini-2.5-flash', provider: { name: 'google-vertex' } })).toEqual({
      providerOptions: { google: { thinkingConfig: { includeThoughts: true } } },
    });

    await execute(fixture.adapter, {
      model: { id: 'model-gemini', name: 'gemini-3-flash-preview', provider: { id: 'prov-google', name: 'google' } },
    });
    expect(provider.requests[0].providerOptions).toMatchObject({
      google: { thinkingConfig: { includeThoughts: true } },
    });
  });

  it('enables google.thinkingConfig.includeThoughts by default for all Google models and omits it for non-Google providers', () => {
    const fixture = adapterFixture();
    const build = (model: Record<string, unknown>, agent?: Record<string, unknown>) => (fixture.adapter as any).buildProviderOptions(model, agent);

    expect(build({ name: 'gemini-1.5-pro', provider: { name: 'google' } })).toEqual({
      providerOptions: { google: { thinkingConfig: { includeThoughts: true } } },
    });
    expect(build({ name: 'gemini-3-flash-preview', provider: { name: 'openai' } })).toEqual({});
    expect(build({ name: 'gpt-5', provider: { name: 'openai' } })).toEqual({});
  });

  it('maps agent.reasoningEffort to Google Gemini 3 thinkingLevel (never minimal on Pro) and Gemini 2.5 thinkingBudget', () => {
    const fixture = adapterFixture();
    const build = (model: Record<string, unknown>, agent?: Record<string, unknown>) => (fixture.adapter as any).buildProviderOptions(model, agent);

    expect(build({ name: 'gemini-3.1-pro-preview', provider: { name: 'google' } }, { reasoningEffort: 0.05 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingLevel: 'low' },
    });
    expect(build({ name: 'gemini-3.1-pro-preview', provider: { name: 'google' } }, { reasoningEffort: 0.3 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingLevel: 'low' },
    });
    expect(build({ name: 'gemini-3.1-pro-preview', provider: { name: 'google' } }, { reasoningEffort: 0.55 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingLevel: 'medium' },
    });
    expect(build({ name: 'gemini-3.1-pro-preview', provider: { name: 'google' } }, { reasoningEffort: 0.9 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingLevel: 'high' },
    });
    expect(build({ name: 'gemini-3-flash-preview', provider: { name: 'google' } }, { reasoningEffort: 0.05 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingLevel: 'minimal' },
    });
    expect(build({ name: 'gemini-2.5-flash', provider: { name: 'google-vertex' } }, { reasoningEffort: 0.5 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingBudget: 12_288 },
    });
    expect(build({ name: 'gemini-2.5-pro', provider: { name: 'google' } }, { reasoningEffort: 0 }).providerOptions.google).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingBudget: 1_024 },
    });
  });
});

describe('AiAdapter strict discoverableToolGroups and mid-generation compaction', () => {
  it('computes discoverableToolGroups strictly from permitted proxied group slugs with zero unauthorized, empty, or depth-filtered groups', async () => {
    const provider = modelFixture();
    const fixture = adapterFixture(provider.model, {
      list_tools: { inputSchema: { type: 'object', properties: { group: { type: 'string' } } }, execute: async () => ({ groups: [] }) },
      search_tools: { inputSchema: { type: 'object', properties: { query: { type: 'string' } } }, execute: async () => ({ tools: [] }) },
      execute_tools: { inputSchema: { type: 'object', properties: { name: { type: 'string' } } }, execute: async () => ({}) },
    });
    fixture.resolver.resolve = async () => ({
      skills: [],
      mcpIds: [],
      toolPermissions: [
        // Permitted proxied tools -> must emit slugs only (NEVER display names with spaces)
        { kind: 'tool', tool: { name: 'file_read', kind: 'builtin', group: { name: 'Filesystem', slug: 'filesystem' } } },
        { kind: 'tool', tool: { name: 'list_lines', kind: 'builtin', group: { name: 'Harness Control', slug: 'harness-control' } } },
        // Depth-filtered subagent tools at depth 0 -> must NOT expose group:subagent or spawn_subagent hint
        { kind: 'tool', tool: { name: 'spawn_subagent', kind: 'builtin', group: { name: 'Subagent', slug: 'subagent' } } },
        { kind: 'tool', tool: { name: 'submit_result', kind: 'builtin', group: { name: 'Subagent', slug: 'subagent' } } },
        // Missing slug (display name only with space) -> must NOT leak display name
        { kind: 'tool', tool: { name: 'remote_read', kind: 'builtin', group: { name: 'Git Workspace' } } },
        // Non-ready custom tool -> must NOT expose its group
        { kind: 'tool', tool: { name: 'broken_custom', kind: 'custom', status: 'review-required', group: { name: 'Custom', slug: 'custom_tools' } } },
      ] as never,
    });

    await execute(fixture.adapter);
    const promptText = JSON.stringify(provider.requests[0].prompt);
    expect(promptText).toContain('Tools (discovery): execute_tools, list_tools, search_tools');
    expect(promptText).toContain(
      'Discoverable tool groups (pass slug to list_tools({ group }) or group:<slug> to search_tools): group:filesystem, group:harness-control',
    );
    expect(promptText).not.toContain('Harness Control');
    expect(promptText).not.toContain('Git Workspace');
    expect(promptText).not.toContain('group:Code Mode');
    expect(promptText).not.toContain('group:code_mode');
    expect(promptText).not.toContain('group:subagent');
    expect(promptText).not.toContain('group:custom_tools');
    expect(promptText).not.toContain('send_task');
    expect(promptText).not.toContain('spawn_subagent');
  });

  it('re-enables mid-generation compaction safely for conversation turns hitting 70% context window without regressing normal turns', async () => {
    let step = 0;
    const provider = modelFixture();
    provider.model.doStream = async () => {
      step += 1;
      const inputTokens = step === 1 ? 3_200 : 120;
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            if (step === 1) {
              controller.enqueue({ type: 'tool-call', toolCallId: 'c1', toolName: 'inspect', input: '{}' });
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                usage: {
                  inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 4, text: 4, reasoning: 0 },
                },
              });
            } else {
              controller.enqueue({ type: 'text-start', id: 'final' });
              controller.enqueue({ type: 'text-delta', id: 'final', delta: 'Compacted and finished' });
              controller.enqueue({ type: 'text-end', id: 'final' });
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: {
                  inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 4, text: 4, reasoning: 0 },
                },
              });
            }
            controller.close();
          },
        }),
      };
    };
    provider.model.doGenerate = async () => ({
      content: [{ type: 'text', text: 'Compacted summary of inspect tool output.' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    });

    const fixture = adapterFixture(provider.model, {
      inspect: { inputSchema: { type: 'object', properties: {} }, execute: async () => ({ inspected: true }) },
    });

    // Conversation turn (no taskId) hitting 70% of 4000-token context window compacts inline cleanly
    const { chunks, result } = await execute(fixture.adapter, {
      model: { id: 'model-1', name: 'test-model', contextWindow: 4_000 },
    });
    expect(chunks.some((c) => c.type === 'context-compaction-started')).toBe(true);
    expect(chunks.some((c) => c.type === 'context-compaction-completed')).toBe(true);
    expect(result.text).toBe('Compacted and finished');

    // Normal turn below threshold emits zero compaction activity
    const quietProvider = modelFixture(undefined, 'Short answer');
    const quietFixture = adapterFixture(quietProvider.model);
    const quiet = await execute(quietFixture.adapter, {
      model: { id: 'model-2', name: 'test-model', contextWindow: 128_000 },
    });
    expect(quiet.chunks.some((c) => String(c.type).startsWith('context-compaction-'))).toBe(false);
    expect(quiet.result.text).toBe('Short answer');
  });

  it('delegates task-scoped mid-generation compaction to MidGenerationCompactionService and records loop-guard diagnostics', async () => {
    let step = 0;
    const provider = modelFixture();
    provider.model.doStream = async () => {
      step += 1;
      const inputTokens = step === 1 ? 3_200 : 120;
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            if (step === 1) {
              controller.enqueue({ type: 'tool-call', toolCallId: 'c1', toolName: 'inspect', input: '{}' });
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                usage: {
                  inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 4, text: 4, reasoning: 0 },
                },
              });
            } else {
              controller.enqueue({ type: 'text-start', id: 'final' });
              controller.enqueue({ type: 'text-delta', id: 'final', delta: 'Task compacted' });
              controller.enqueue({ type: 'text-end', id: 'final' });
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage: {
                  inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 4, text: 4, reasoning: 0 },
                },
              });
            }
            controller.close();
          },
        }),
      };
    };

    const compactionCalls: Array<{ taskId?: string }> = [];
    const fixture = adapterFixture(provider.model, {
      inspect: { inputSchema: { type: 'object', properties: {} }, execute: async () => ({ ok: true }) },
    });
    (fixture.adapter as any).midGenerationCompaction = {
      compact: async (input: { taskId?: string; steps: unknown[] }) => {
        compactionCalls.push({ taskId: input.taskId });
        return { summary: 'Task checkpoint summary', retainedSteps: input.steps, checkpointId: 'cp-1', fallbackUsed: false };
      },
    };

    const { chunks, result } = await execute(fixture.adapter, {
      taskId: 'task-123',
      model: { id: 'model-1', name: 'test-model', contextWindow: 4_000 },
    });
    expect(compactionCalls).toEqual([{ taskId: 'task-123' }]);
    expect(chunks.some((c) => c.type === 'context-compaction-completed' && (c as { checkpointId?: string }).checkpointId === 'cp-1')).toBe(true);
    expect(result.text).toBe('Task compacted');
  });
});
