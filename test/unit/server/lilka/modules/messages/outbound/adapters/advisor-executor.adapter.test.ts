import { describe, expect, it } from 'bun:test';
import { AdvisorExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/advisor-executor.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const mockToolSetBuilder = { buildToolSet: async () => ({}) } as any;

const mockCapabilityResolver = { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any;

const mockUserSettings = { defaultTimeout: 30000 } as any;

const llmModel = { id: 'model-1', name: 'gpt', provider: { name: 'openai', apiKey: 'key' } };

function makeAdvisor(overrides: Record<string, unknown> = {}) {
  return {
    id: 'advisor-1',
    name: 'Researcher',
    systemPrompt: 'You are a research advisor.',
    model: llmModel,
    resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: llmModel }],
    toolUseMode: 'progressive',
    skillUseMode: 'progressive',
    mcpUseMode: 'progressive',
    toolCallPermissions: [],
    ...overrides,
  } as any;
}

function createAdapter(repo: any) {
  return new AdvisorExecutorAdapter(createPinoLoggerMock() as any, mockToolSetBuilder, mockCapabilityResolver, repo);
}

async function drain(stream: AsyncGenerator<any, any, any>) {
  const events: any[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { events, result: next.value };
}

describe('AdvisorExecutorAdapter guards', () => {
  const caller = { id: 'caller-1' } as any;

  it('has MAX_DEPTH of 3 shared with subagent execution', () => {
    expect(AdvisorExecutorAdapter.MAX_DEPTH).toBe(3);
  });

  it('errors when depth has reached MAX_DEPTH', async () => {
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor() });
    const { events, result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 3,
        userSettings: mockUserSettings,
      }),
    );
    expect(events[0].type).toBe('advisor-error');
    expect(result.errorCode).toBe('ADVISOR_MAX_DEPTH');
  });

  it('errors when the advisor does not exist', async () => {
    const adapter = createAdapter({
      findAgentById: async () => {
        throw new Error('not found');
      },
    });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller,
        advisorRef: { id: 'missing' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_FOUND');
  });

  it('errors when an agent tries to consult itself', async () => {
    const selfAdvisor = makeAdvisor({ id: 'caller-1' });
    const adapter = createAdapter({ findAgentById: async () => selfAdvisor });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller,
        advisorRef: { id: 'caller-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_SELF_CONSULT');
  });

  it('errors when the advisor has no Lilka model (ACP-only)', async () => {
    const acpAdvisor = makeAdvisor({ model: null, resolvedExecutionSequence: [{ type: 'acp', id: 'acp-1', entity: {} }] });
    const adapter = createAdapter({ findAgentById: async () => acpAdvisor });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_LLM');
  });

  it('errors when the question is empty', async () => {
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor() });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller,
        advisorRef: { id: 'advisor-1' },
        question: '   ',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_EMPTY_QUESTION');
  });

  it('blocks consulting an advisor that belongs to another project (by id)', async () => {
    const foreignAdvisor = makeAdvisor({ scopeProjectId: 'project-B' });
    const projectCaller = { id: 'caller-1', scopeProjectId: 'project-A' } as any;
    const adapter = createAdapter({ findAgentById: async () => foreignAdvisor });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: projectCaller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_OUT_OF_SCOPE');
  });

  it('blocks a global advisor for a project caller (same-project only)', async () => {
    const projectCaller = { id: 'caller-1', scopeProjectId: 'project-A' } as any;
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor({ scopeProjectId: null }) });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: projectCaller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_OUT_OF_SCOPE');
  });

  it('allows a same-project advisor', async () => {
    const projectCaller = { id: 'caller-1', scopeProjectId: 'project-A' } as any;
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor({ scopeProjectId: 'project-A' }) });
    (adapter as any).startStream = async () => ({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: 'ok' };
        yield { type: 'finish', finishReason: 'stop', totalUsage: { totalTokens: 1 } };
      })(),
    });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: projectCaller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBeUndefined();
  });
});

describe('AdvisorExecutorAdapter happy path', () => {
  const caller = { id: 'caller-1' } as any;

  it('runs the advisor one-shot and returns its final text with cost applied', async () => {
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor() });
    // Stub the underlying stream so no real LLM call happens.
    (adapter as any).startStream = async () => ({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: 'Consider using a cache.' };
        yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
      })(),
    });

    const { events, result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller,
        advisorRef: { id: 'advisor-1' },
        question: 'How do I speed this up?',
        context: 'Hot path in the request handler.',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );

    expect(events[0].type).toBe('advisor-start');
    expect(events.some((e) => e.type === 'advisor-text-delta')).toBe(true);
    expect(events.at(-1).type).toBe('advisor-done');
    expect(result.text).toBe('Consider using a cache.');
    expect(result.advisorId).toBe('advisor-1');
    expect(result.advisorName).toBe('Researcher');
    expect(result.usage?.totalTokens).toBe(15);
    expect(result.usage?.costStatus).toBeDefined();
  });

  it('inherits the execution projectId when building the advisor tool set', async () => {
    let seenOptions: any;
    const toolSetBuilder = {
      buildToolSet: async (_permissions: any, options: any) => {
        seenOptions = options;
        return {};
      },
    };
    const adapter = new AdvisorExecutorAdapter(createPinoLoggerMock() as any, toolSetBuilder as any, mockCapabilityResolver, {
      findAgentById: async () => makeAdvisor({ scopeProjectId: 'owner-project' }),
    } as any);
    await (adapter as any).buildAdvisorTools(makeAdvisor(), { toolPermissions: [], skills: [] }, undefined, {
      projectId: 'active-project',
      conversationId: 'active-conversation',
    });
    expect(seenOptions.projectId).toBe('active-project');
    expect(seenOptions.conversationId).toBe('active-conversation');
    // Empty grants remain a leaf; explicit narrowed links may opt into bounded nesting.
    expect(seenOptions.subagentToolNames).toEqual([]);
    expect(seenOptions.advisorBindings).toEqual({});
    expect(seenOptions.maxDepth).toBe(3);
  });

  it('grants list_tools, search_tools, and execute_tools for bounded advisors with MCP permissions', async () => {
    const toolSetBuilder = {
      buildToolSet: async () => ({
        list_tools: {},
        search_tools: {},
        execute_tools: {},
        unauthorized_tool: {},
      }),
    };
    const adapter = new AdvisorExecutorAdapter(createPinoLoggerMock() as any, toolSetBuilder as any, mockCapabilityResolver, {
      findAgentById: async () => makeAdvisor(),
    } as any);
    const tools = await (adapter as any).buildAdvisorTools(
      makeAdvisor(),
      { toolPermissions: [{ kind: 'mcp', mcp: { name: 'github' } }], skills: [] },
      undefined,
      { projectId: 'active-project' },
      true,
    );
    expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
  });
});

describe('Advisor shared Action Surface runtime', () => {
  it('routes an ordinary advisor through AiContract with lazy authorized tools, output budget, usage and cancellation', async () => {
    const { AiContract } = await import('@/server/lilka/messages/domain/contracts/ai.contract');
    const { MemoryContextContract } = await import('@/server/lilka/messages/domain/contracts/memory-context.contract');
    const { KnowledgeContextContract } = await import('@/server/lilka/messages/domain/contracts/knowledge-context.contract');
    const { CognitiveContextSelectionContract } = await import('@/server/lilka/messages/domain/contracts/cognitive-context-selection.contract');
    const { resolveAdvisorPolicy } = await import('@/server/shared/types/advisor-policy');
    type Input = Parameters<AiContract['generateStream']>[0];
    let request: Input | undefined;
    let builds = 0;
    const controller = new AbortController();
    const child = makeAdvisor();
    const policy = resolveAdvisorPolicy({ permissions: { toolNames: ['safe'] }, limits: { maxOutputTokens: 256 } } as never);
    const binding = { kind: 'advisor', advisorAgentId: child.id, advisorPolicy: policy };
    const caller = { id: 'caller', toolCallPermissions: [binding, { kind: 'tool', tool: { name: 'safe' } }] };
    const capabilities = {
      resolve: async (id: string) => ({
        skills: id === caller.id ? [] : [{ id: 'private-skill', name: 'Private skill', description: 'not granted', files: [] }],
        toolPermissions:
          id === caller.id
            ? caller.toolCallPermissions
            : [
                { kind: 'tool', tool: { name: 'safe' } },
                { kind: 'tool', tool: { name: 'ungranted' } },
              ],
      }),
    };
    const runtime = {
      generateStream: async function* (input: Input) {
        request = input;
        expect(builds).toBe(0);
        await input.childExecution!.buildTools();
        yield { type: 'text-delta' as const, text: 'bounded answer' };
        return {
          text: 'bounded answer',
          streamParts: [],
          finishReason: 'stop',
          usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 },
        };
      },
    };
    const moduleRef = {
      get: (token: unknown) => {
        if (token === AiContract) return runtime;
        if (token === MemoryContextContract) return { buildContext: async () => ({}) };
        if (token === KnowledgeContextContract) return { prepareContext: async () => ({ context: '', citations: [] }) };
        if (token === CognitiveContextSelectionContract)
          return { select: async (input: Input) => ({ memoryContext: input.memoryContext, knowledge: { context: '', citations: [] } }) };
        throw new Error('Unexpected dependency');
      },
    };
    const adapter = new AdvisorExecutorAdapter(
      createPinoLoggerMock() as never,
      {
        buildToolSet: async (permissions: typeof caller.toolCallPermissions, options: Record<string, unknown>) => {
          builds++;
          expect(permissions.map((permission) => ('tool' in permission ? permission.tool.name : ''))).toEqual(['safe']);
          expect(options.mcpUseMode).toBe('progressive');
          expect(options.workspaceCwd).toBe('/allowed/workspace');
          return { safe: {} };
        },
      } as never,
      capabilities as never,
      { findAgentById: async () => child } as never,
      moduleRef as never,
    );
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: caller as never,
        advisorRef: { id: child.id },
        question: 'inspect safely',
        executionContext: { workspaceRoot: '/allowed/workspace' },
        depth: 1,
        userSettings: mockUserSettings,
        abortSignal: controller.signal,
      }),
    );
    expect(result.text).toBe('bounded answer');
    expect(result.usage.totalTokens).toBe(6);
    expect(builds).toBe(1);
    expect(request!.childExecution!.maxOutputTokens).toBe(256);
    expect(request!.childExecution!.delegation).toBe('runtime');
    expect(request!.childExecution!.attachedSkills).toEqual([]);
    expect(request!.context?.currentPath).toBe('/allowed/workspace');
    expect(request!.abortSignal!.aborted).toBe(false);
    controller.abort();
    expect(request!.abortSignal!.aborted).toBe(true);
  });
});

it('preserves scoped advisor project when capturing principal without an existing execution context', async () => {
  const projects: any[] = [];
  const adapter = new AdvisorExecutorAdapter(
    createPinoLoggerMock() as any,
    mockToolSetBuilder,
    {
      resolve: async (_agentId: string, projectId: string) => {
        projects.push(projectId);
        return { toolPermissions: [], skills: [] };
      },
    } as any,
    {} as any,
  );
  await expect(
    (adapter as any).startStream(makeAdvisor({ scopeProjectId: 'scoped-project' }), llmModel, 'question', { activeAccountId: 'account-A' }),
  ).rejects.toThrow('child_runtime_unavailable');
  expect(projects).toEqual(['scoped-project']);
});
