import { describe, expect, it } from 'bun:test';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SubagentExecutorAdapter', () => {
  const mockToolSetBuilder = {
    buildToolSet: () => ({}),
  } as any;
  const mockUserSettings = {
    defaultTemperature: 0.7,
    defaultMaxTokens: 1000,
    defaultTopP: 1,
    defaultPresencePenalty: 0,
    defaultFrequencyPenalty: 0,
    defaultTimeout: 30000,
  } as any;

  const mockBindingResolver = {
    resolve: async () => ({
      skills: [{ id: 'skill-1', name: 'Repo implementation workflow', description: 'Use for scoped repo edits.', files: [{ path: 'SKILL.md' }] }],
      mcpIds: [],
      toolPermissions: [],
    }),
  } as any;

  const mockAdvisorExecutor = {
    // biome-ignore lint/correctness/useYield: fixture returns without emitting.
    consultAdvisorStream: async function* () {
      return { text: 'advisor answer' };
    },
  } as any;

  const createService = () => new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockToolSetBuilder, mockBindingResolver, mockAdvisorExecutor);

  it('keeps objective, task order and active execution scope when starting a team leader', async () => {
    const service = createService();
    const executionContext = { projectId: 'active-project', conversationId: 'active-conversation' };
    const abortSignal = new AbortController().signal;
    let received: any;
    (service as any).executeSubagentStream = async function* (params: any) {
      received = params;
      yield { type: 'text-delta', text: 'leader output' };
      return { text: 'done' };
    };
    const stream = service.executeTeamStream({
      parentAgent: { id: 'parent' } as any,
      model: {} as any,
      objective: 'Ship a scoped fix',
      suggestedTasks: ['Reproduce', 'Verify'],
      leaderSystemPrompt: 'Stay within the project',
      depth: 1,
      userSettings: mockUserSettings,
      executionContext,
      abortSignal,
    });
    expect((await stream.next()).value).toEqual({ type: 'text-delta', text: 'leader output' });
    expect((await stream.next()).value).toEqual({ text: 'done' });
    expect(received).toMatchObject({
      role: 'team-leader',
      prompt: '## Objective\nShip a scoped fix\n\n## Suggested Tasks\n1. Reproduce\n2. Verify',
      systemPrompt: 'Stay within the project',
      executionContext,
      abortSignal,
    });
  });

  it('uses the authoritative execution project instead of the agent ownership project', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (_permissions: any, options: any) => {
        received = options;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, builder as any, mockBindingResolver);
    await (service as any).buildToolsForDepth(
      { id: 'parent', scopeProjectId: 'owner-project' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: [], skills: [] },
      undefined,
      undefined,
      undefined,
      { projectId: 'active-project', conversationId: 'active-conversation' },
    );
    expect(received.projectId).toBe('active-project');
    expect(received.conversationId).toBe('active-conversation');
    expect(received.subagentDiscovery.pauseParent).toBe(true);
  });

  it('does not pause a team leader turn on ask_parent (the answer loop owns it)', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (_permissions: any, options: any) => {
        received = options;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, builder as any, mockBindingResolver);
    await (service as any).buildToolsForDepth(
      { id: 'parent' },
      {},
      mockUserSettings,
      1,
      'team-leader',
      { toolPermissions: [], skills: [] },
      undefined,
      undefined,
      undefined,
      { projectId: null },
    );
    expect(received.subagentDiscovery.pauseParent).toBe(false);
  });

  it('publishes the leader worker runtime to the delegation context', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (_permissions: any, options: any) => {
        received = options;
        return {};
      },
    };
    const runtime = { launch: async () => ({ workerId: 'w', status: 'running' as const }) };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, builder as any, mockBindingResolver);
    await (service as any).buildToolsForDepth(
      { id: 'parent' },
      {},
      mockUserSettings,
      1,
      'team-leader',
      { toolPermissions: [], skills: [] },
      undefined,
      undefined,
      undefined,
      { projectId: null },
      runtime,
    );
    expect(received.subagentDiscovery.workerRuntime).toBe(runtime);
  });

  it('does not invent an active project from ownership when execution has no project', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (_permissions: any, options: any) => {
        received = options;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, builder as any, mockBindingResolver);
    await (service as any).buildToolsForDepth(
      { id: 'parent', scopeProjectId: 'owner-project' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: [], skills: [] },
      undefined,
      undefined,
      undefined,
      { projectId: null },
    );
    expect(received.projectId).toBeUndefined();
  });

  it('omits conversation tools without authoritative context while preserving unrelated permissions', async () => {
    let received: any;
    const builder = {
      buildToolSet: async (permissions: any) => {
        received = permissions;
        return {};
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, builder as any, mockBindingResolver);
    const permissions = ['search_conversations', 'read_conversation_messages', 'rename_current_conversation', 'other_tool'].map((name) => ({
      tool: { name },
    }));
    await (service as any).buildToolsForDepth(
      { id: 'parent' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: permissions, skills: [] },
      undefined,
      undefined,
      undefined,
      { projectId: null },
    );
    expect(received.map((p: any) => p.tool.name)).toEqual(['other_tool']);
    await (service as any).buildToolsForDepth(
      { id: 'parent' },
      {},
      mockUserSettings,
      1,
      'worker',
      { toolPermissions: permissions, skills: [] },
      undefined,
      undefined,
      undefined,
      { projectId: 'active-project' },
    );
    expect(received.map((p: any) => p.tool.name)).toEqual(['search_conversations', 'read_conversation_messages', 'other_tool']);
  });

  it('preserves authoritative context through nested discovery and direct delegation', async () => {
    const service = createService();
    const seen: any[] = [];
    // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
    (service as any).executeSubagentStream = async function* (params: any) {
      seen.push(params);
      return { text: 'done' };
    };
    // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
    (service as any).executeTeamStream = async function* (params: any) {
      seen.push(params);
      return { text: 'done' };
    };
    const context = { projectId: 'active-project', conversationId: 'active-conversation' };
    const discovery = (service as any).buildSubagentDiscovery({ id: 'parent' }, {}, mockUserSettings, 1, undefined, undefined, undefined, context);
    for (const name of ['spawn_subagent', 'spawn_subagent_team']) {
      const args = {
        prompt: 'read history',
        systemPrompt: 'scoped',
        objective: 'history',
        suggestedTasks: ['read'],
        leaderSystemPrompt: 'scoped',
      };
      await discovery.executeSubagent(name, args);
      const stream = (service as any).handleSubagentToolCall(name, args, {}, {}, mockUserSettings, 'child', 1, undefined, context);
      for await (const _event of stream) {
      }
    }
    expect(seen).toHaveLength(4);
    expect(seen.every((params) => params.executionContext === context)).toBe(true);
  });

  it('reports an explicit failure when tool steps end without a final result', async () => {
    const service = createService();
    const result = {
      fullStream: (async function* () {
        yield { type: 'finish', finishReason: 'tool-calls' };
      })(),
    };
    const stream = (service as any).processStream(result, 'child', 1, {}, {}, mockUserSettings);
    const event = await stream.next();
    expect(event.value.type).toBe('subagent-error');
    expect(event.value.error).toContain('without a final result');
    const completed = await stream.next();
    expect(completed.done).toBe(true);
    expect(completed.value.text).toContain('Error:');
  });

  it('routes a nested ask_advisor tool-call to the advisor executor at depth+1 and re-emits as subagent events', async () => {
    const seen: any[] = [];
    const advisorExecutor = {
      consultAdvisorStream: async function* (params: any) {
        seen.push(params);
        yield { type: 'advisor-text-delta', advisorSessionId: 's', depth: params.depth, text: 'advice' };
        return { text: 'final advice', usage: { totalTokens: 3 } };
      },
    };
    const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockToolSetBuilder, mockBindingResolver, advisorExecutor as any);
    const result = {
      fullStream: (async function* () {
        yield { type: 'tool-call', toolCallId: 'a', toolName: 'ask_advisor', input: { advisorId: 'advisor-9', question: 'help' } };
        yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
      })(),
    };
    const events: any[] = [];
    const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings, undefined, {
      projectId: 'p1',
    });
    let next = await stream.next();
    while (!next.done) {
      events.push(next.value);
      next = await stream.next();
    }
    // Advisor consulted at depth+1 (2) from a subagent running at depth 1.
    expect(seen[0].depth).toBe(2);
    expect(seen[0].advisorRef).toEqual({ id: 'advisor-9', name: undefined });
    expect(seen[0].executionContext).toEqual({ projectId: 'p1' });
    // Advisor text is re-emitted as subagent events and folded into the result.
    expect(events.some((e) => e.type === 'subagent-text-delta' && e.text === 'advice')).toBe(true);
    expect(next.value.text).toContain('[Advisor result]: final advice');
  });

  describe('ask_parent (subagent → parent dialogue)', () => {
    it('processStream emits subagent-question and returns a pausedForParent signal', async () => {
      const service = createService();
      const result = {
        fullStream: (async function* () {
          yield { type: 'text-delta', text: 'thinking... ' };
          yield {
            type: 'tool-call',
            toolCallId: 'p',
            toolName: 'ask_parent',
            input: { question: 'Which DB?', context: 'weighing options' },
          };
        })(),
      };
      const events: any[] = [];
      const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      // Emits the tool-call and the question event.
      expect(events.some((e) => e.type === 'subagent-tool-call' && e.toolName === 'ask_parent')).toBe(true);
      const questionEvent = events.find((e) => e.type === 'subagent-question');
      expect(questionEvent).toBeDefined();
      expect(questionEvent.question).toBe('Which DB?');
      expect(questionEvent.context).toBe('weighing options');
      // Returns a pause carrying the same questionId as the emitted event.
      expect(next.value.pausedForParent).toBeDefined();
      expect(next.value.pausedForParent.questionId).toBe(questionEvent.questionId);
      expect(next.value.pausedForParent.question).toBe('Which DB?');
      expect(next.value.text).toContain('thinking...');
    });

    it('processStream pauses when ask_parent arrives through execute_tool', async () => {
      const service = createService();
      const result = {
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'e', toolName: 'execute_tool', input: { name: 'ask_parent', arguments: { question: 'Which DB?' } } };
          yield {
            type: 'tool-result',
            toolCallId: 'e',
            toolName: 'execute_tool',
            output: { control: 'ask_parent', questionId: 'q-9', question: 'Which DB?', context: 'weighing options', status: 'pending' },
          };
        })(),
      };
      const events: any[] = [];
      const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      const questionEvent = events.find((e) => e.type === 'subagent-question');
      expect(questionEvent).toMatchObject({ questionId: 'q-9', question: 'Which DB?', context: 'weighing options' });
      expect(next.value.pausedForParent).toEqual({ questionId: 'q-9', question: 'Which DB?', context: 'weighing options' });
    });

    it('processStream ignores preliminary results when reading control envelopes', async () => {
      const service = createService();
      const result = {
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'e', toolName: 'execute_tool', input: { name: 'ask_parent', arguments: { question: 'Which DB?' } } };
          yield {
            type: 'tool-result',
            toolCallId: 'e',
            toolName: 'execute_tool',
            preliminary: true,
            output: { control: 'ask_parent', questionId: 'q-1', question: 'Which DB?', status: 'pending' },
          };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
      };
      const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let next = await stream.next();
      while (!next.done) next = await stream.next();
      expect(next.value.pausedForParent).toBeUndefined();
    });

    it('processStream forwards streamed spawn events and folds the terminal result', async () => {
      const service = createService();
      const result = {
        fullStream: (async function* () {
          yield {
            type: 'tool-call',
            toolCallId: 's1',
            toolName: 'execute_tool',
            input: { name: 'spawn_subagent', arguments: { prompt: 'p', systemPrompt: 's' } },
          };
          yield {
            type: 'tool-result',
            toolCallId: 's1',
            toolName: 'execute_tool',
            preliminary: true,
            output: { subagentEvent: { type: 'subagent-text-delta', subagentId: 'worker', depth: 2, text: 'working' } },
          };
          yield { type: 'tool-result', toolCallId: 's1', toolName: 'execute_tool', output: { text: 'child final' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
      };
      const events: any[] = [];
      const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      expect(events.some((e) => e.type === 'subagent-text-delta' && e.text === 'working')).toBe(true);
      expect(next.value.text).toContain('[Subagent result]: child final');
    });

    it('processStream treats an accepted execute_tool submit as terminal', async () => {
      const service = createService();
      const result = {
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'e', toolName: 'execute_tool', input: { name: 'submit_result', arguments: { result: 'final' } } };
          yield { type: 'tool-result', toolCallId: 'e', toolName: 'execute_tool', output: { control: 'submit_result', accepted: true, result: 'final' } };
        })(),
      };
      const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let next = await stream.next();
      while (!next.done) next = await stream.next();
      expect(next.value.text).toBe('final');
    });

    it('processStream pauses on ask_parent and accepts submit_result arriving through execute_tools', async () => {
      const service = createService();
      const askResult = {
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'et1', toolName: 'execute_tools', input: { name: 'ask_parent', args: { question: 'Which schema?' } } };
          yield {
            type: 'tool-result',
            toolCallId: 'et1',
            toolName: 'execute_tools',
            output: { control: 'ask_parent', questionId: 'q-et', question: 'Which schema?', status: 'pending' },
          };
        })(),
      };
      const askStream = (service as any).processStream(askResult, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let askNext = await askStream.next();
      while (!askNext.done) askNext = await askStream.next();
      expect(askNext.value.pausedForParent).toEqual({ questionId: 'q-et', question: 'Which schema?', context: undefined });

      const submitResult = {
        fullStream: (async function* () {
          yield {
            type: 'tool-call',
            toolCallId: 'et2',
            toolName: 'execute_tools',
            input: { name: 'submit_result', args: { result: 'done via execute_tools' } },
          };
          yield {
            type: 'tool-result',
            toolCallId: 'et2',
            toolName: 'execute_tools',
            output: { control: 'submit_result', accepted: true, result: 'done via execute_tools' },
          };
        })(),
      };
      const submitStream = (service as any).processStream(submitResult, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let submitNext = await submitStream.next();
      while (!submitNext.done) submitNext = await submitStream.next();
      expect(submitNext.value.text).toBe('done via execute_tools');
    });

    it('processStream surfaces an inline error for a malformed ask_parent (empty question) and does not pause', async () => {
      const service = createService();
      const result = {
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'p', toolName: 'ask_parent', input: { question: '   ' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
      };
      const stream = (service as any).processStream(result, 'child', 1, { id: 'parent' }, { provider: {} }, mockUserSettings);
      let next = await stream.next();
      while (!next.done) next = await stream.next();
      expect(next.value.pausedForParent).toBeUndefined();
      expect(next.value.text).toContain('ask_parent error');
    });

    it('resolveParentAnswer enqueues on the coordinator, awaits the answer, and emits subagent-answer', async () => {
      const answers = new Map<string, string>();
      const coordinator = {
        enqueueQuestionWithId: (input: any) => {
          return {
            questionId: input.questionId,
            promise: Promise.resolve(
              answers.has(input.questionId) ? { status: 'answered', answer: answers.get(input.questionId) } : { status: 'answered', answer: 'Use Postgres.' },
            ),
          };
        },
      };
      const service = new SubagentExecutorAdapter(
        createPinoLoggerMock() as any,
        mockToolSetBuilder,
        mockBindingResolver,
        mockAdvisorExecutor,
        coordinator as any,
      );
      const events: any[] = [];
      const gen = (service as any).resolveParentAnswer({ questionId: 'q-1', question: 'Which DB?', context: undefined }, 'child', 1, undefined, {
        generationRunId: '33333333-3333-3333-3333-333333333333',
      });
      let next = await gen.next();
      while (!next.done) {
        events.push(next.value);
        next = await gen.next();
      }
      expect(next.value).toBe('Use Postgres.');
      const answerEvent = events.find((e) => e.type === 'subagent-answer');
      expect(answerEvent).toBeDefined();
      expect(answerEvent.answer).toBe('Use Postgres.');
      expect(answerEvent.questionId).toBe('q-1');
    });

    it('resolveParentAnswer falls back to best-judgement text when no coordinator/run is available', async () => {
      const service = createService();
      const events: any[] = [];
      const gen = (service as any).resolveParentAnswer({ questionId: 'q-2', question: 'X?', context: undefined }, 'child', 1, undefined, undefined);
      let next = await gen.next();
      while (!next.done) {
        events.push(next.value);
        next = await gen.next();
      }
      expect(events.find((e) => e.type === 'subagent-answer')).toBeDefined();
      expect(next.value).toContain('best judgement');
    });

    it('resolveParentAnswer returns a graceful message when the parent cancels the question', async () => {
      const coordinator = {
        enqueueQuestionWithId: (input: any) => ({
          questionId: input.questionId,
          promise: Promise.resolve({ status: 'cancelled', reason: 'cancelled' }),
        }),
      };
      const service = new SubagentExecutorAdapter(
        createPinoLoggerMock() as any,
        mockToolSetBuilder,
        mockBindingResolver,
        mockAdvisorExecutor,
        coordinator as any,
      );
      const gen = (service as any).resolveParentAnswer({ questionId: 'q-3', question: 'X?' }, 'child', 1, undefined, {
        generationRunId: '33333333-3333-3333-3333-333333333333',
      });
      let next = await gen.next();
      while (!next.done) next = await gen.next();
      expect(next.value).toContain('could not answer');
    });
  });

  describe('static properties', () => {
    it('has MAX_DEPTH of 3 and MAX_TOOL_STEPS of 100', () => {
      expect(SubagentExecutorAdapter.MAX_DEPTH).toBe(3);
      expect(SubagentExecutorAdapter.MAX_TOOL_STEPS).toBe(100);
    });

    it('passes parent abortSignal directly to runtime.generateStream without imposing a 120s wall-clock cap', async () => {
      let receivedStreamOptions: any;
      const fakeAi = {
        generateStream: (opts: any) => {
          receivedStreamOptions = opts;
          return (async function* () {
            yield { type: 'text-delta', text: 'ok' };
            yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
          })();
        },
      };
      const fakeModuleRef = {
        get: (token: any) => {
          if (token?.name === 'AiContract') return fakeAi;
          if (token?.name === 'MemoryContextContract') return { buildContext: async () => undefined };
          if (token?.name === 'KnowledgeContextContract') return { buildContext: async () => ({ context: undefined }) };
          if (token?.name === 'CognitiveContextSelectionContract')
            return { select: async (args: any) => ({ memoryContext: args.memoryContext, knowledge: { context: undefined } }) };
          return undefined;
        },
      };
      const service = new SubagentExecutorAdapter(
        createPinoLoggerMock() as any,
        mockToolSetBuilder,
        mockBindingResolver,
        mockAdvisorExecutor,
        undefined,
        fakeModuleRef as any,
      );
      const parentController = new AbortController();
      await (service as any).startStream(
        { id: 'm1', name: 'model', provider: { name: 'openai', apiKey: 'k' } },
        'sys',
        'prompt',
        { id: 'parent', name: 'Parent' },
        { ...mockUserSettings, defaultTimeout: 120_000 },
        1,
        'worker',
        undefined,
        undefined,
        parentController.signal,
        { projectId: null },
      );

      expect(receivedStreamOptions.abortSignal).toBe(parentController.signal);
      expect(receivedStreamOptions.childExecution.maxToolSteps).toBe(100);
    });

    it('exposes SUBAGENT_TOOL_NAMES from shared constant', () => {
      expect([...SUBAGENT_TOOL_NAMES]).toEqual(['spawn_subagent', 'spawn_subagent_team', 'submit_result', 'ask_parent']);
    });
  });

  describe('executeSubagentStream', () => {
    it('yields subagent-error when depth exceeds MAX_DEPTH', async () => {
      const service = createService();
      const parentAgent = {
        id: 'parent-1',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test',
        systemPrompt: 'You are a test assistant',
        depth: 3,
        userSettings: mockUserSettings,
      });

      const events: any[] = [];
      for await (const event of stream) {
        events.push(event);
      }

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe('subagent-error');
      expect(events[0].error).toContain('Maximum subagent depth');
    });

    it('yields subagent-start as first event when depth is valid', async () => {
      const service = createService();
      const parentAgent = {
        id: 'parent-1',
        name: 'ResearcherAgent',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
        systemPrompt: 'You are a researcher',
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test task',
        systemPrompt: 'You are a researcher',
        depth: 0,
        userSettings: mockUserSettings,
      });

      const first = await stream.next();
      expect(first.done).toBe(false);
      expect(first.value).toMatchObject({
        type: 'subagent-start',
        depth: 0,
        role: 'You are a researcher',
      });
      expect((first.value as any).subagentId).toBeDefined();

      // Clean up - the stream will fail at streamText since model is mocked
      // This is expected in unit tests
      try {
        await stream.return({ text: '' } as any);
      } catch {
        // Expected
      }
    });
  });

  // buildTools tests moved to tool-set-builder.service.test.ts

  describe('leader coordination (Task 4: leader spawns workers concurrently + answers ask_parent)', () => {
    const RUN_ID = '44444444-4444-4444-4444-444444444444' as UUID;

    // Builds a service whose private startStream is stubbed to return controlled
    // fullStreams. `router(role, priorTurns, prompt)` picks the stream for each call.
    const buildLeaderService = (
      coordinator: SubagentDialogueCoordinator,
      router: (role: string, priorTurns: any[] | undefined, prompt: string) => AsyncIterable<any>,
    ) => {
      const service = new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockToolSetBuilder, mockBindingResolver, mockAdvisorExecutor, coordinator);
      (service as any).startStream = async (
        _model: any,
        _systemPrompt: string,
        prompt: string,
        _parentAgent: any,
        _userSettings: any,
        _depth: number,
        role: string,
        ..._rest: any[]
      ) => {
        const priorTurns = _rest[_rest.length - 1];
        return { fullStream: router(role, Array.isArray(priorTurns) ? priorTurns : undefined, prompt) };
      };
      return service;
    };

    const model = { id: 'm', name: 'test', provider: { name: 'openai', apiKey: 'k' } } as any;
    const parentAgent = { id: 'parent', toolUseMode: AgentCapabilityMode.DISCOVERY } as any;

    const runLeader = async (service: SubagentExecutorAdapter, coordinatorRunId: UUID, abortSignal?: AbortSignal) => {
      const events: any[] = [];
      const stream = service.executeSubagentStream({
        parentAgent,
        model,
        prompt: 'Coordinate the team.',
        systemPrompt: 'You are the team leader.',
        depth: 0,
        role: 'team-leader',
        userSettings: mockUserSettings,
        abortSignal,
        executionContext: { generationRunId: coordinatorRunId, projectId: 'p1' },
      });
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      return { events, result: next.value };
    };

    it('spawns workers concurrently and completes when leader + workers finish and the queue is empty', async () => {
      const coordinator = new SubagentDialogueCoordinator();
      const startedWorkers: string[] = [];
      const service = buildLeaderService(coordinator, (role, _prior, prompt) => {
        if (role === 'worker') {
          startedWorkers.push(prompt);
          return (async function* () {
            yield { type: 'text-delta', text: `worker for ${prompt}` };
            yield { type: 'tool-call', toolCallId: 's', toolName: 'submit_result', input: { result: `done:${prompt}` } };
          })();
        }
        // Leader main turn: spawn two workers then submit_result.
        return (async function* () {
          yield { type: 'tool-call', toolCallId: 'a', toolName: 'spawn_subagent', input: { prompt: 'task-A', systemPrompt: 'sysA' } };
          yield { type: 'tool-call', toolCallId: 'b', toolName: 'spawn_subagent', input: { prompt: 'task-B', systemPrompt: 'sysB' } };
          yield { type: 'tool-call', toolCallId: 'r', toolName: 'submit_result', input: { result: 'leader done' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })();
      });

      const { events, result } = await runLeader(service, RUN_ID);

      // Both workers were spawned (concurrency: both start regardless of leader submit).
      expect(startedWorkers.sort()).toEqual(['task-A', 'task-B']);
      // Worker events are forwarded through the leader stream.
      expect(events.some((e) => e.type === 'subagent-text-delta' && e.text === 'worker for task-A')).toBe(true);
      expect(events.some((e) => e.type === 'subagent-text-delta' && e.text === 'worker for task-B')).toBe(true);
      // Leader spawn tool-calls forwarded.
      expect(events.filter((e) => e.type === 'subagent-tool-call' && e.toolName === 'spawn_subagent')).toHaveLength(2);
      // Completes with the leader's submit_result text.
      expect(result.text).toBe('leader done');
      // Queue is drained.
      expect(coordinator.hasPending(RUN_ID)).toBe(false);
    });

    it('answers a worker ask_parent via a leader answer turn and submits it with accumulated context', async () => {
      const coordinator = new SubagentDialogueCoordinator();
      const answerTurnPriorContexts: any[][] = [];
      const service = buildLeaderService(coordinator, (role, prior, prompt) => {
        if (role === 'worker') {
          // Worker asks the parent, receives an answer, then submits.
          return (async function* () {
            const { promise } = coordinator.enqueueQuestion({ runId: RUN_ID, subagentId: 'w', depth: 1, question: `Q from ${prompt}` });
            const outcome = await promise;
            const answer = outcome.status === 'answered' ? outcome.answer : 'no-answer';
            yield { type: 'text-delta', text: `worker got: ${answer}` };
            yield { type: 'tool-call', toolCallId: 's', toolName: 'submit_result', input: { result: `done with ${answer}` } };
          })();
        }
        if (role === 'team-leader' && prior && prior.length > 0) {
          // Leader answer turn (has accumulated prior context).
          answerTurnPriorContexts.push(prior);
          return (async function* () {
            yield { type: 'text-delta', text: 'Use Postgres.' };
            yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
          })();
        }
        // Leader main turn: spawn one worker, then submit.
        return (async function* () {
          yield { type: 'tool-call', toolCallId: 'a', toolName: 'spawn_subagent', input: { prompt: 'task-A', systemPrompt: 'sysA' } };
          yield { type: 'tool-call', toolCallId: 'r', toolName: 'submit_result', input: { result: 'leader done' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })();
      });

      const { events, result } = await runLeader(service, RUN_ID);

      // The leader answered the worker's question.
      const answerEvent = events.find((e) => e.type === 'subagent-answer');
      expect(answerEvent).toBeDefined();
      expect(answerEvent.answer).toBe('Use Postgres.');
      // The worker resumed with the parent's answer.
      expect(events.some((e) => e.type === 'subagent-text-delta' && e.text === 'worker got: Use Postgres.')).toBe(true);
      // The answer turn carried accumulated context (the worker's question).
      expect(answerTurnPriorContexts.length).toBe(1);
      expect(JSON.stringify(answerTurnPriorContexts[0])).toContain('Q from task-A');
      // Run completed cleanly, no deadlock, queue empty.
      expect(result.text).toBe('leader done');
      expect(coordinator.hasPending(RUN_ID)).toBe(false);
    });

    it('accumulates context across multiple answered questions', async () => {
      const coordinator = new SubagentDialogueCoordinator();
      const answerContexts: any[][] = [];
      let answerCount = 0;
      const service = buildLeaderService(coordinator, (role, prior, prompt) => {
        if (role === 'worker') {
          return (async function* () {
            const { promise } = coordinator.enqueueQuestion({ runId: RUN_ID, subagentId: prompt, depth: 1, question: `Q-${prompt}` });
            const outcome = await promise;
            const answer = outcome.status === 'answered' ? outcome.answer : 'x';
            yield { type: 'tool-call', toolCallId: 's', toolName: 'submit_result', input: { result: `${prompt}:${answer}` } };
          })();
        }
        if (role === 'team-leader' && prior && prior.length > 0) {
          answerContexts.push(prior);
          answerCount += 1;
          const label = `A${answerCount}`;
          return (async function* () {
            yield { type: 'text-delta', text: label };
            yield { type: 'finish', finishReason: 'stop', totalUsage: { totalTokens: 1 } };
          })();
        }
        return (async function* () {
          yield { type: 'tool-call', toolCallId: 'a', toolName: 'spawn_subagent', input: { prompt: 'wA', systemPrompt: 's' } };
          yield { type: 'tool-call', toolCallId: 'b', toolName: 'spawn_subagent', input: { prompt: 'wB', systemPrompt: 's' } };
          yield { type: 'tool-call', toolCallId: 'r', toolName: 'submit_result', input: { result: 'leader done' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { totalTokens: 1 } };
        })();
      });

      const { events } = await runLeader(service, RUN_ID);

      // Two questions answered (serialized, one at a time).
      const answers = events.filter((e) => e.type === 'subagent-answer');
      expect(answers.length).toBe(2);
      // The second answer turn's context includes the first answered pair (accumulated).
      const secondContext = JSON.stringify(answerContexts[1]);
      expect(secondContext).toContain('A1');
      expect(coordinator.hasPending(RUN_ID)).toBe(false);
    });

    it('cancels all pending questions on abort so no worker hangs', async () => {
      const coordinator = new SubagentDialogueCoordinator();
      const controller = new AbortController();
      let workerOutcome: any;
      const service = buildLeaderService(coordinator, (role, _prior, prompt) => {
        if (role === 'worker') {
          return (async function* () {
            const { promise } = coordinator.enqueueQuestion({ runId: RUN_ID, subagentId: prompt, depth: 1, question: 'Q' });
            // Abort while the worker is blocked waiting for the parent answer.
            controller.abort();
            workerOutcome = await promise;
            yield { type: 'tool-call', toolCallId: 's', toolName: 'submit_result', input: { result: 'worker done' } };
          })();
        }
        // Leader main turn spawns one worker then finishes (no submit_result text).
        return (async function* () {
          yield { type: 'tool-call', toolCallId: 'a', toolName: 'spawn_subagent', input: { prompt: 'wA', systemPrompt: 's' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { totalTokens: 1 } };
        })();
      });

      const { result } = await runLeader(service, RUN_ID, controller.signal);

      // The blocked worker was released via cancellation (no hang).
      expect(workerOutcome).toBeDefined();
      expect(workerOutcome.status).toBe('cancelled');
      expect(coordinator.hasPending(RUN_ID)).toBe(false);
      // The run terminated (did not deadlock).
      expect(result).toBeDefined();
    });
  });
});
