import { describe, expect, it } from 'bun:test';
import { AdvisorExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/advisor-executor.adapter';
import type { AdvisorStreamEvent } from '@/server/shared/types/message-generation.type';

/**
 * End-to-end-ish integration for the advisor consultation flow. We avoid booting the full
 * Nest module (blocked by a pre-existing agencies↔projects circular import unrelated to this
 * feature) and instead wire the real AdvisorExecutorAdapter against an in-memory agent repo and
 * a stubbed LLM stream, validating: caller → resolve advisor → one-shot answer with the advisor's
 * own model/tools, project-context inheritance, allow-list enforcement, and the guard paths.
 */

const llmModel = { id: 'model-adv', name: 'gpt', provider: { name: 'openai', apiKey: 'k', billingMode: 'byok' } };

function advisorAgent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'advisor-1',
    name: 'SecurityReviewer',
    systemPrompt: 'You review code for security issues.',
    model: llmModel,
    resolvedExecutionSequence: [{ type: 'model', id: 'model-adv', entity: llmModel }],
    toolUseMode: 'direct',
    skillUseMode: 'direct',
    mcpUseMode: 'direct',
    scopeProjectId: null,
    toolCallPermissions: [{ kind: 'tool', tool: { name: 'file_read' } }],
    ...overrides,
  } as any;
}

function buildAdapter(options: { advisor?: any; captureToolOptions?: (o: any) => void } = {}) {
  const advisor = options.advisor ?? advisorAgent();
  const agentRepository = {
    findAgentById: async (id: string) => {
      if (id === advisor.id) return advisor;
      throw new Error(`agent ${id} not found`);
    },
    findAllAgents: async () => [advisor],
  } as any;
  const toolSetBuilder = {
    buildToolSet: async (_permissions: any, opts: any) => {
      options.captureToolOptions?.(opts);
      return {};
    },
  } as any;
  const capabilityResolver = { resolve: async () => ({ toolPermissions: advisor.toolCallPermissions ?? [], skills: [] }) } as any;
  const progressive = { queryToolInstructions: async () => '', querySkillInstructions: async () => '', queryMcpInstructions: async () => '' } as any;
  const aiPort = { getModelInstanceAsync: async () => ({}) } as any;
  const githubCopilot = { stream: async function* () {} } as any;
  const logger = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} } as any;

  const adapter = new AdvisorExecutorAdapter(logger, aiPort, toolSetBuilder, progressive, capabilityResolver, agentRepository, githubCopilot);
  // Deterministic advisor turn: no real provider call.
  (adapter as any).startStream = async () => ({
    fullStream: (async function* () {
      yield { type: 'text-delta', text: 'Use parameterized queries to avoid SQL injection.' };
      yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 40, outputTokens: 12, totalTokens: 52 } };
    })(),
  });
  return adapter;
}

async function collect(stream: AsyncGenerator<AdvisorStreamEvent, any, any>) {
  const events: AdvisorStreamEvent[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { events, result: next.value };
}

describe('ask_advisor consultation (integration)', () => {
  const userSettings = { defaultTimeout: 30000 } as any;

  it('consults a configured advisor one-shot and returns its answer, inheriting the project context', async () => {
    const adapter = buildAdapter();
    // Verify project-context inheritance directly against the real tool-set build path.
    let toolOptions: any;
    const adapterForTools = buildAdapter({ captureToolOptions: (o) => (toolOptions = o) });
    (adapterForTools as any).startStream = undefined; // force use of the real startStream → buildAdvisorTools
    await (adapterForTools as any).buildAdvisorTools(advisorAgent(), { toolPermissions: [], skills: [] }, undefined, {
      projectId: 'proj-42',
      conversationId: 'conv-9',
    });
    expect(toolOptions.projectId).toBe('proj-42');
    expect(toolOptions.conversationId).toBe('conv-9');
    // Advisor is a leaf — no advisor-style tools exposed to it.
    expect(toolOptions.subagentToolNames).toEqual([]);

    const { events, result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: [] } as any,
        advisorRef: { id: 'advisor-1' },
        question: 'Is this login query safe?',
        depth: 1,
        userSettings,
        executionContext: { projectId: 'proj-42', conversationId: 'conv-9' },
      }),
    );

    // Streamed lifecycle events.
    expect(events[0]).toMatchObject({ type: 'advisor-start', advisorId: 'advisor-1', advisorName: 'SecurityReviewer', depth: 1 });
    expect(events.some((e) => e.type === 'advisor-text-delta')).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: 'advisor-done' });

    // One-shot final answer with cost + attribution.
    expect(result.text).toContain('parameterized queries');
    expect(result.advisorId).toBe('advisor-1');
    expect(result.usage.totalTokens).toBe(52);
    expect(result.usage.costStatus).toBeDefined();
  });

  it('enforces the caller allow-list', async () => {
    const adapter = buildAdapter();
    const { result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: ['some-other-advisor'] } as any,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_ALLOWED');
  });

  it('allows a whitelisted advisor', async () => {
    const adapter = buildAdapter();
    const { result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: ['advisor-1'] } as any,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings,
      }),
    );
    expect(result.errorCode).toBeUndefined();
    expect(result.text).toContain('parameterized queries');
  });

  it('blocks consulting an ACP-only advisor with no Lilka model', async () => {
    const adapter = buildAdapter({ advisor: advisorAgent({ model: null, resolvedExecutionSequence: [{ type: 'acp', id: 'acp-1', entity: {} }] }) });
    const { result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: [] } as any,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_NOT_LLM');
  });

  it('blocks advisor recursion beyond the maximum depth', async () => {
    const adapter = buildAdapter();
    const { result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: [] } as any,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: AdvisorExecutorAdapter.MAX_DEPTH,
        userSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_MAX_DEPTH');
  });

  it('blocks consulting an advisor from another project', async () => {
    const adapter = buildAdapter({ advisor: advisorAgent({ scopeProjectId: 'project-B' }) });
    const { result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: [], scopeProjectId: 'project-A' } as any,
        advisorRef: { id: 'advisor-1' },
        question: 'q',
        depth: 1,
        userSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_OUT_OF_SCOPE');
  });

  it('rejects an empty question before opening a stream', async () => {
    const adapter = buildAdapter();
    const { result } = await collect(
      adapter.consultAdvisorStream({
        callerAgent: { id: 'caller', advisorAgentIds: [] } as any,
        advisorRef: { id: 'advisor-1' },
        question: '  ',
        depth: 1,
        userSettings,
      }),
    );
    expect(result.errorCode).toBe('ADVISOR_EMPTY_QUESTION');
  });
});
