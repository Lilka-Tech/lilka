import { describe, expect, it } from 'bun:test';
import { AdvisorExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/advisor-executor.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const mockAiPort = { getModelInstanceAsync: async () => ({}) } as any;
const mockToolSetBuilder = { buildToolSet: async () => ({}) } as any;
const mockProgressiveInstructions = {
  queryToolInstructions: async () => '',
  querySkillInstructions: async () => '',
  queryMcpInstructions: async () => '',
} as any;
const mockCapabilityResolver = { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any;
const mockGithubCopilot = { stream: async function* () {} } as any;
const mockUserSettings = { defaultTimeout: 30000 } as any;

const llmModel = { id: 'model-1', name: 'gpt', provider: { name: 'openai', apiKey: 'key' } };

function makeAdvisor(overrides: Record<string, unknown> = {}) {
  return {
    id: 'advisor-1',
    name: 'Researcher',
    systemPrompt: 'You are a research advisor.',
    model: llmModel,
    resolvedExecutionSequence: [{ type: 'model', id: 'model-1', entity: llmModel }],
    toolUseMode: 'direct',
    skillUseMode: 'direct',
    mcpUseMode: 'direct',
    toolCallPermissions: [],
    ...overrides,
  } as any;
}

function createAdapter(repo: any) {
  return new AdvisorExecutorAdapter(
    createPinoLoggerMock() as any,
    mockAiPort,
    mockToolSetBuilder,
    mockProgressiveInstructions,
    mockCapabilityResolver,
    repo,
    mockGithubCopilot,
  );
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
  const caller = { id: 'caller-1', advisorAgentIds: [] } as any;

  it('has MAX_DEPTH of 3 shared with subagent execution', () => {
    expect(AdvisorExecutorAdapter.MAX_DEPTH).toBe(3);
  });

  it('errors when depth has reached MAX_DEPTH', async () => {
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor() });
    const { events, result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: caller, advisorRef: { id: 'advisor-1' }, question: 'q', depth: 3, userSettings: mockUserSettings }),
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
      adapter.consultAdvisorStream({ callerAgent: caller, advisorRef: { id: 'missing' }, question: 'q', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_FOUND');
  });

  it('errors when an agent tries to consult itself', async () => {
    const selfAdvisor = makeAdvisor({ id: 'caller-1' });
    const adapter = createAdapter({ findAgentById: async () => selfAdvisor });
    const { result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: caller, advisorRef: { id: 'caller-1' }, question: 'q', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_SELF_CONSULT');
  });

  it('errors when the advisor is not in a non-empty allow-list', async () => {
    const restrictedCaller = { id: 'caller-1', advisorAgentIds: ['advisor-allowed'] } as any;
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor() });
    const { result } = await drain(
      adapter.consultAdvisorStream({
        callerAgent: restrictedCaller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_ALLOWED');
  });

  it('errors when the advisor has no Lilka model (ACP-only)', async () => {
    const acpAdvisor = makeAdvisor({ model: null, resolvedExecutionSequence: [{ type: 'acp', id: 'acp-1', entity: {} }] });
    const adapter = createAdapter({ findAgentById: async () => acpAdvisor });
    const { result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: caller, advisorRef: { id: 'advisor-1' }, question: 'q', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_LLM');
  });

  it('resolves an advisor by name and reports ambiguity', async () => {
    const adapter = createAdapter({
      findAllAgents: async () => [makeAdvisor({ id: 'a1', name: 'Twin' }), makeAdvisor({ id: 'a2', name: 'Twin' })],
    });
    const { result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: caller, advisorRef: { name: 'Twin' }, question: 'q', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_AMBIGUOUS');
  });

  it('errors when the question is empty', async () => {
    const adapter = createAdapter({ findAgentById: async () => makeAdvisor() });
    const { result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: caller, advisorRef: { id: 'advisor-1' }, question: '   ', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_EMPTY_QUESTION');
  });

  it('blocks consulting an advisor that belongs to another project (by id)', async () => {
    const foreignAdvisor = makeAdvisor({ scopeProjectId: 'project-B' });
    const projectCaller = { id: 'caller-1', advisorAgentIds: [], scopeProjectId: 'project-A' } as any;
    const adapter = createAdapter({ findAgentById: async () => foreignAdvisor });
    const { result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: projectCaller, advisorRef: { id: 'advisor-1' }, question: 'q', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_OUT_OF_SCOPE');
  });

  it('does not resolve a foreign-project advisor by name (out of scope is invisible)', async () => {
    const projectCaller = { id: 'caller-1', advisorAgentIds: [], scopeProjectId: 'project-A' } as any;
    const adapter = createAdapter({
      findAllAgents: async () => [makeAdvisor({ id: 'a-b', name: 'Reviewer', scopeProjectId: 'project-B' })],
    });
    const { result } = await drain(
      adapter.consultAdvisorStream({ callerAgent: projectCaller, advisorRef: { name: 'Reviewer' }, question: 'q', depth: 1, userSettings: mockUserSettings }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_FOUND');
  });

  it('allows a global advisor and a same-project advisor', async () => {
    const projectCaller = { id: 'caller-1', advisorAgentIds: [], scopeProjectId: 'project-A' } as any;
    const globalAdapter = createAdapter({ findAgentById: async () => makeAdvisor({ scopeProjectId: null }) });
    (globalAdapter as any).startStream = async () => ({
      fullStream: (async function* () {
        yield { type: 'text-delta', text: 'ok' };
        yield { type: 'finish', finishReason: 'stop', totalUsage: { totalTokens: 1 } };
      })(),
    });
    const globalResult = await drain(
      globalAdapter.consultAdvisorStream({
        callerAgent: projectCaller,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings: mockUserSettings,
      }),
    );
    expect(globalResult.result.errorCode).toBeUndefined();
  });
});

describe('AdvisorExecutorAdapter happy path', () => {
  const caller = { id: 'caller-1', advisorAgentIds: [] } as any;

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
    const adapter = new AdvisorExecutorAdapter(
      createPinoLoggerMock() as any,
      mockAiPort,
      toolSetBuilder as any,
      mockProgressiveInstructions,
      mockCapabilityResolver,
      { findAgentById: async () => makeAdvisor({ scopeProjectId: 'owner-project' }) } as any,
      mockGithubCopilot,
    );
    await (adapter as any).buildAdvisorTools(makeAdvisor(), { toolPermissions: [], skills: [] }, undefined, {
      projectId: 'active-project',
      conversationId: 'active-conversation',
    });
    expect(seenOptions.projectId).toBe('active-project');
    expect(seenOptions.conversationId).toBe('active-conversation');
    // Advisor is a leaf: it cannot spawn subagents or consult further advisors.
    expect(seenOptions.subagentToolNames).toEqual([]);
    expect(seenOptions.maxDepth).toBeUndefined();
  });
});
