import { describe, expect, it } from 'bun:test';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any;
}

function createStreamIdlePauseTracker() {
  return new StreamIdlePauseTracker();
}

function createFallbackContinuation() {
  return new FallbackContinuationService();
}

function createAcpUserPromptCoordinator() {
  return { hasPending: () => false, cancelPending: () => undefined } as any;
}

function createStreamCollector() {
  return new AssistantStreamCollectorService();
}

function createMemoryContext(context: any = {}) {
  return { buildContext: async () => context } as any;
}

function createAcpStream() {
  return {
    generateStream: async function* () {
      yield { type: 'text-delta', text: '' } as any;
      return { text: '', streamParts: [] };
    },
  } as any;
}

function agentWithModel(extra: Record<string, unknown> = {}) {
  const model = { id: 'model-1', name: 'test-model' };
  return { id: 'agent-1', model, resolvedExecutionSequence: [{ type: 'model', id: model.id, entity: model }], ...extra };
}

function createStepContext(
  step: Partial<{
    id: string;
    name: string;
    description: string | null;
    agentId: string;
    agencyWorkflow: Record<string, unknown>;
    allowedNextStepIds: string[];
    finalStepId: string;
    failStepId: string;
  }> = {},
) {
  return {
    queryTaskStepContext: async () => ({
      id: step.id ?? 'step-1',
      name: step.name ?? 'Draft',
      description: step.description ?? 'Write the response',
      agentId: step.agentId ?? 'agent-1',
      agentName: 'Agent',
      agencyWorkflow: step.agencyWorkflow,
      allowedNextStepIds: step.allowedNextStepIds,
      finalStepId: step.finalStepId,
      failStepId: step.failStepId,
    }),
  } as any;
}

describe('GenerateTaskStepMessageUseCase', () => {
  it('puts the agent role in system context and keeps the current input in the user message', async () => {
    let capturedParsedPrompt: any = null;
    let capturedHistory: any[] = [];
    let capturedMemoryContext: any;
    let capturedMemoryBuildInput: any;
    let capturedSystemPrompt: string | undefined;
    let capturedAgencyContext: string | undefined;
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
          capturedSystemPrompt = data.agent.systemPrompt;
          capturedAgencyContext = data.agencyContext;
          yield { type: 'text-delta', text: '' } as any;
          return { text: 'assistant output', streamParts: [] };
        },
      } as any,
      createAcpStream(),
      {
        getOrCreateDefault: async () => ({ id: 'local-settings-1', activeAccountId: null, defaultTemperature: 0 }),
      } as any,
      {
        createUserTaskMessage: async () => ({}),
        createAssistantTaskMessage: async () => ({ id: 'message-1' }),
        findHistoryByTaskId: async () => [],
        updateMessage: async () => ({}),
      } as any,
      {
        queryAgentById: async () => agentWithModel({ systemPrompt: 'Write the response' }),
      } as any,
      createStepContext({
        agencyWorkflow: {
          name: 'Delivery team',
          description: 'Ship a validated change',
          members: [
            { stepId: 'step-1', stepName: 'Draft', stepDescription: 'Write the response', agentName: 'Agent', allowedNextStepIds: ['step-2'] },
            { stepId: 'step-2', stepName: 'Review', stepDescription: 'Review the response', agentName: 'Reviewer', allowedNextStepIds: [] },
          ],
        },
        allowedNextStepIds: ['step-2'],
        finalStepId: 'step-final',
        failStepId: 'step-fail',
      }),
      {
        resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }),
      } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      {
        buildContext: async (input: any) => {
          capturedMemoryBuildInput = input;
          return {
            userMemory: {
              scopeType: 'user',
              scopeId: 'local-settings-1',
              entries: [{ id: 'memory-1', title: 'Testing', content: 'Use focused tests.' }],
            },
          };
        },
      } as any,
      { execute: async () => ({}) } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createAcpUserPromptCoordinator(),
      logger,
    );

    const result = await useCase.execute({
      taskId: 'task-1',
      stepId: 'step-1',
      input: 'new prompt',
      inputSource: 'user-input',
    });

    expect(result.output).toBe('assistant output');
    expect(capturedParsedPrompt[0].text).toBe('new prompt');
    expect(capturedSystemPrompt).toBe('Write the response');
    expect(capturedAgencyContext).toContain('<line_context>');
    expect(capturedAgencyContext).toContain('Line: Delivery team');
    expect(capturedAgencyContext).toContain('1. Draft [YOU ARE HERE] -> Review');
    expect(capturedAgencyContext).not.toContain('Review -> Completed');
    expect(capturedAgencyContext).toContain('Current station: Draft');
    expect(capturedAgencyContext).toContain('- Review (step-2) [owner: Reviewer] — Review the response');
    expect(capturedAgencyContext).not.toContain('Responsibility: Write the response');
    expect(capturedHistory).toEqual([]);
    expect(capturedMemoryContext.userMemory.entries[0].content).toBe('Use focused tests.');
    expect(capturedMemoryBuildInput.userProfileId).toBe('local-settings-1');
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
        findHistoryByTaskId: async () => [],
      } as any,
      {
        queryAgentById: async () => ({
          id: 'agent-1',
          name: 'Agent',
          systemPrompt: 'Base system prompt',
          model: { id: 'model-1', name: 'test-model' },
          resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: { id: 'model-1', name: 'test-model' } }],
          skills: [{ id: 'skill-agent', name: 'Agent Skill', description: 'Description only for the agent skill' }],
        }),
      } as any,
      createStepContext(),
      resolver,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      createMemoryContext(),
      { execute: async () => ({}) } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createAcpUserPromptCoordinator(),
      logger,
    );

    const result = await useCase.execute({
      taskId: 'task-1',
      stepId: 'step-1',
      input: '/Summarize //Deep Review @./src/example.ts @"./src/My File.ts" keep this concise',
      inputSource: 'user-input',
    });

    expect(result.output).toBe('ok');
    expect(captured.parsedPrompt[0].text).toBe('/Summarize keep this concise');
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
    expect(captured.agent.systemPrompt).toContain('Base system prompt');
    expect(captured.agencyContext).toContain('Role: Draft\nInstructions: Write the response');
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
        findHistoryByTaskId: async () => [],
      } as any,
      { queryAgentById: async () => agentWithModel() } as any,
      createStepContext(),
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: (taskId: string, stepId: string, chunk: any) => published.push({ taskId, stepId, ...chunk }) } as any,
      createMemoryContext(),
      { execute: async () => ({}) } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createAcpUserPromptCoordinator(),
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

  it('captures the complete ACP task request and journals every response part under the same model call', async () => {
    const capturedSnapshots: any[] = [];
    const journalBatches: any[] = [];
    const journalCall = { id: 'model-call-1', executionId: 'trace-1', sentAt: new Date() };
    const useCase = new GenerateTaskStepMessageUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {} as any,
      {
        generateStream: async function* (data: any) {
          await data.onContextReady({
            modelInput: { systemPrompt: 'ACP role', messages: [{ role: 'user', content: 'agency input' }] },
            requestMetadata: { providerEnvelope: { method: 'session/prompt' }, tools: [{ name: 'read_file' }] },
          });
          yield { type: 'reasoning-delta', text: 'thinking' } as any;
          yield { type: 'tool-call', toolCallId: 'tool-1', toolName: 'read_file', input: { path: 'a.ts' } } as any;
          yield { type: 'tool-result', toolCallId: 'tool-1', toolName: 'read_file', output: 'ok' } as any;
          yield { type: 'context-compaction-completed', activityId: 'compact-1', summary: 'summary' } as any;
          yield { type: 'text-delta', text: 'done' } as any;
          return { text: 'done', streamParts: [] };
        },
      } as any,
      { getOrCreateDefault: async () => ({ id: 'settings-1', activeAccountId: null, defaultTemperature: 0 }) } as any,
      {
        createUserTaskMessage: async () => ({ id: 'user-message-1' }),
        createAssistantTaskMessage: async () => ({ id: 'assistant-message-1' }),
        updateMessage: async () => ({}),
        findHistoryByTaskId: async () => [],
      } as any,
      {
        queryAgentById: async () => ({
          id: 'agent-1',
          name: 'ACP Agent',
          systemPrompt: 'ACP role',
          resolvedExecutionSequence: [{ type: 'acp', entity: { name: 'Cursor', command: 'cursor-agent' } }],
        }),
      } as any,
      createStepContext(),
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      createStreamCollector(),
      { publishTaskChunk: () => {} } as any,
      createMemoryContext(),
      { execute: async () => ({}) } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createAcpUserPromptCoordinator(),
      createLogger(),
      {
        ensureTaskTrace: async () => ({ id: 'trace-1' }),
        captureTaskContext: async (taskId: string, snapshot: any) => capturedSnapshots.push({ taskId, ...snapshot }),
      } as any,
      {
        startModelCall: async () => journalCall,
        markModelCallSent: async () => {},
        getModelCall: async () => journalCall,
        appendPartBatch: async (batch: any) => journalBatches.push(batch),
        correlateMessage: async () => {},
        closeModelCall: async () => {},
      } as any,
    );

    const result = await useCase.execute({ taskId: 'task-1', stepId: 'step-1', input: 'agency input', projectId: 'project-1' });

    expect(result.output).toBe('done');
    expect(capturedSnapshots).toHaveLength(1);
    expect(capturedSnapshots[0]).toMatchObject({
      taskId: 'task-1',
      stepId: 'step-1',
      modelCallId: 'model-call-1',
      context: {
        modelInput: { systemPrompt: 'ACP role', messages: [{ role: 'user', content: 'agency input' }] },
        requestMetadata: { providerEnvelope: { method: 'session/prompt' }, tools: [{ name: 'read_file' }] },
      },
    });
    expect(journalBatches.flatMap((batch) => batch.parts).map((part) => part.type)).toEqual([
      'reasoning-delta',
      'tool-call',
      'tool-result',
      'context-compaction-completed',
      'text-delta',
    ]);
    expect(journalBatches.every((batch) => batch.modelCallId === 'model-call-1')).toBe(true);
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
        findHistoryByTaskId: async () => [],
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
      { execute: async () => ({}) } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      createStreamIdlePauseTracker(),
      createFallbackContinuation(),
      createAcpUserPromptCoordinator(),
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
