import { describe, expect, it } from 'bun:test';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
}

function createStreamCollector() {
  return new AssistantStreamCollectorService();
}

function createMemoryContext(context = '') {
  return { buildContext: async () => context } as any;
}

function createImprovementSignals() {
  return { create: async () => ({ id: 'signal-1' }) } as any;
}

function createAcpStream() {
  return {
    generateStream: async function* () {
      yield { type: 'text-delta', text: '' } as any;
      return { text: '', streamParts: [] };
    },
  } as any;
}

function createStepContext(step: Partial<{ id: string; name: string; description: string | null; agentId: string }> = {}) {
  return {
    queryTaskStepContext: async () => ({
      id: step.id ?? 'step-1',
      name: step.name ?? 'Draft',
      description: step.description ?? 'Write the response',
      agentId: step.agentId ?? 'agent-1',
      agentName: 'Agent',
    }),
  } as any;
}

describe('GenerateTaskStepMessageUseCase', () => {
  it('builds model context from the step description and current input', async () => {
    let capturedParsedPrompt: any = null;
    let capturedHistory: any[] = [];
    let capturedMemoryContext: string | undefined;
    const logger = createLogger();

    const useCase = new GenerateTaskStepMessageUseCase(
      {
        parse: (prompt: string) => [{ type: 'text', text: prompt }],
      } as any,
      {
        generateStream: async function* (data: any) {
          capturedParsedPrompt = data.parsedPrompt;
          capturedHistory = data.history;
          capturedMemoryContext = data.memoryContext;
          yield { type: 'text-delta', text: '' } as any;
          return { text: 'assistant output', streamParts: [] };
        },
      } as any,
      createAcpStream(),
      {
        getOrCreateDefault: async () => ({ defaultTemperature: 0 }),
      } as any,
      {
        createUserTaskMessage: async () => ({}),
        createAssistantTaskMessage: async () => ({ id: 'message-1' }),
      } as any,
      {
        queryAgentById: async () => ({ id: 'agent-1', model: { name: 'test-model' } }),
      } as any,
      createStepContext(),
      {
        resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }),
      } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      createMemoryContext('Use focused tests.'),
      createImprovementSignals(),
      logger,
    );

    const result = await useCase.execute({
      taskId: 'task-1',
      stepId: 'step-1',
      input: 'new prompt',
      inputSource: 'user-input',
    });

    expect(result.output).toBe('assistant output');
    expect(capturedParsedPrompt[0].text).toContain('Task step:\nDraft');
    expect(capturedParsedPrompt[0].text).toContain('Step description:\nWrite the response');
    expect(capturedParsedPrompt[0].text).toContain('Input:\nnew prompt');
    expect(capturedHistory).toEqual([]);
    expect(capturedMemoryContext).toBe('Use focused tests.');
  });

  it('sends slash commands, explicit SKILL.md and file mentions to the LLM payload', async () => {
    const logger = createLogger();
    const resolver = new PromptDirectiveResolverService(
      logger,
      {
        queryCommandById: async () => null,
        queryCommands: async () => [
          {
            id: 'cmd-1',
            name: 'Summarize',
            description: 'Summarizes user input',
            inputTemplate: 'Summarize this:\n{{input}}',
            agentId: 'agent-1',
          },
        ],
      } as any,
      {
        querySkills: async () => [
          {
            id: 'skill-explicit',
            name: 'Deep Review',
            description: 'Runs a deep review',
            files: [{ id: 'file-1', path: 'SKILL.md', content: '# Deep Review\nFull SKILL.md instructions' }],
          },
        ],
      } as any,
      {
        readText: async (path: string) => (path.includes('My File') ? 'quoted path content' : 'export const marked = true;'),
        stat: async () => ({ size: 64, isFile: true }),
      } as any,
    );

    let captured: any = null;
    const useCase = new GenerateTaskStepMessageUseCase(
      {
        parse: (prompt: string) => [{ type: 'text', text: prompt }],
      } as any,
      {
        generateStream: async function* (data: any) {
          captured = data;
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', streamParts: [] };
        },
      } as any,
      createAcpStream(),
      {
        getOrCreateDefault: async () => ({ defaultTemperature: 0 }),
      } as any,
      {
        createUserTaskMessage: async () => ({}),
        createAssistantTaskMessage: async () => ({ id: 'message-1' }),
      } as any,
      {
        queryAgentById: async () => ({
          id: 'agent-1',
          name: 'Agent',
          systemPrompt: 'Base system prompt',
          model: { name: 'test-model' },
          skills: [{ id: 'skill-agent', name: 'Agent Skill', description: 'Description only for the agent skill' }],
        }),
      } as any,
      createStepContext(),
      resolver,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      createMemoryContext(),
      createImprovementSignals(),
      logger,
    );

    const result = await useCase.execute({
      taskId: 'task-1',
      stepId: 'step-1',
      input: '/Summarize //Deep Review @./src/example.ts @"./src/My File.ts" keep this concise',
      inputSource: 'user-input',
    });

    expect(result.output).toBe('ok');
    expect(captured.parsedPrompt[0].text).toContain('Task step:\nDraft');
    expect(captured.parsedPrompt[0].text).toContain('Input:\nSummarize this:\nkeep this concise');
    expect(captured.parsedPrompt).toContainEqual({
      type: 'file',
      mediaType: 'text/markdown',
      url: 'skill://skill-explicit/SKILL.md',
      name: 'Deep Review/SKILL.md',
      textPreview: '# Deep Review\nFull SKILL.md instructions',
      delivery: 'text',
    });
    expect(captured.parsedPrompt).toContainEqual({
      type: 'file',
      mediaType: 'application/typescript',
      url: 'file://./src/example.ts',
      name: 'example.ts',
      textPreview: 'export const marked = true;',
      delivery: 'text',
    });
    expect(captured.parsedPrompt).toContainEqual({
      type: 'file',
      mediaType: 'application/typescript',
      url: 'file://./src/My File.ts',
      name: 'My File.ts',
      textPreview: 'quoted path content',
      delivery: 'text',
    });
    expect(captured.agent.systemPrompt).toBe('Base system prompt');
    expect(captured.agent.systemPrompt).not.toContain('Full SKILL.md instructions');
  });

  it('publishes task-scoped model chunks through the message stream service', async () => {
    const published: any[] = [];
    const useCase = new GenerateTaskStepMessageUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'hello' } as any;
          yield { type: 'reasoning-delta', text: 'thinking' } as any;
          yield { type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } } as any;
          yield { type: 'tool-result', toolName: 'read_file', output: 'ok' } as any;
          return { text: 'hello', streamParts: [] };
        },
      } as any,
      createAcpStream(),
      { getOrCreateDefault: async () => ({ defaultTemperature: 0 }) } as any,
      {
        createUserTaskMessage: async () => ({}),
        createAssistantTaskMessage: async () => ({ id: 'message-1' }),
      } as any,
      { queryAgentById: async () => ({ id: 'agent-1', model: { name: 'test-model' } }) } as any,
      createStepContext(),
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: (taskId: string, stepId: string, chunk: any) => published.push({ taskId, stepId, ...chunk }) } as any,
      createMemoryContext(),
      createImprovementSignals(),
      createLogger(),
    );

    await useCase.execute({ taskId: 'task-1', stepId: 'step-1', input: 'prompt' });

    expect(published).toMatchObject([
      { taskId: 'task-1', stepId: 'step-1', type: 'text-delta', text: 'hello' },
      { taskId: 'task-1', stepId: 'step-1', type: 'reasoning-delta', text: 'thinking' },
      { taskId: 'task-1', stepId: 'step-1', type: 'tool-call', toolName: 'read_file', input: { path: 'a.ts' } },
      { taskId: 'task-1', stepId: 'step-1', type: 'tool-result', toolName: 'read_file', output: 'ok' },
    ]);
  });

  it('does not duplicate assistant task messages when improvement signal capture fails', async () => {
    let assistantMessages = 0;
    const useCase = new GenerateTaskStepMessageUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'hello' } as any;
          return { text: 'hello', streamParts: [] };
        },
      } as any,
      createAcpStream(),
      { getOrCreateDefault: async () => ({ defaultTemperature: 0 }) } as any,
      {
        createUserTaskMessage: async () => ({}),
        createAssistantTaskMessage: async () => {
          assistantMessages += 1;
          return { id: 'message-1' };
        },
      } as any,
      { queryAgentById: async () => ({ id: 'agent-1', model: { name: 'test-model' } }) } as any,
      createStepContext(),
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      createMemoryContext(),
      {
        create: async () => {
          throw new Error('signal unavailable');
        },
      } as any,
      createLogger(),
    );

    const result = await useCase.execute({ taskId: 'task-1', stepId: 'step-1', input: 'prompt' });

    expect(result.output).toBe('hello');
    expect(assistantMessages).toBe(1);
  });

  it('throws when agent is not found', async () => {
    const logger = createLogger();
    const useCase = new GenerateTaskStepMessageUseCase(
      { parse: () => [] } as any,
      {} as any,
      createAcpStream(),
      {} as any,
      {
        createUserTaskMessage: async () => ({}),
        createAssistantTaskMessage: async () => ({}),
      } as any,
      {
        queryAgentById: async () => {
          throw new Error('Agent a not found');
        },
      } as any,
      createStepContext({ agentId: 'a' }),
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      createMemoryContext(),
      createImprovementSignals(),
      logger,
    );

    expect(
      useCase.execute({
        taskId: 'missing',
        stepId: 'step-1',
        input: 'p',
      }),
    ).rejects.toThrow('Agent a not found');
  });
});
