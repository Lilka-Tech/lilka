import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const decisionModels = [
  { id: '20000000-0000-4000-8000-000000000001', name: 'Fake', backendKind: 'fake' },
  { id: '20000000-0000-4000-8000-000000000002', name: 'Jev', backendKind: 'jev' },
];

const baseAgent = {
  id: 'agent-1',
  type: 'internal',
  name: 'Agent',
  description: '',
  scopeType: 'project',
  scopeProjectId: 'project-1',
  executionSequence: [],
  contextStrategy: 'sliding-window',
  toolCallPermissions: [],
  knowledgeLabIds: [],
  knowledgeLabs: [],
  injectSkillMarkdown: false,
  injectKnowledgeContext: false,
  decisionModelId: null,
  decisionMode: 'none',
  decisionPolicy: null,
  decisionModel: null,
};

let updateCalls: Array<Record<string, unknown>>;

mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
  setApiTokenGetter: () => undefined,
  trpcClient: {},
  apiTrpc: {},
  apiTrpcClient: {},
  TRPCProvider: ({ children }: { children: unknown }) => children,
  trpc: {
    useUtils: () => ({
      agentRouter: {
        queryAgentById: { invalidate: async () => undefined },
        queryAgents: { invalidate: async () => undefined },
        queryAgentsByProject: { invalidate: async () => undefined },
      },
    }),
    modelRouter: { queryModels: { useQuery: () => ({ data: [] }) } },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [] }) } },
    knowledgeLabsRouter: { queryLabs: { useQuery: () => ({ data: [] }) } },
    systemBehaviorRouter: { querySystemBehaviors: { useQuery: () => ({ data: [] }) } },
    agentRouter: {
      cognitiveEngines: {
        useQuery: () => ({
          data: decisionModels.map((model) => ({ ref: { kind: 'decision', id: model.id }, name: model.name, capabilities: ['selection', 'confidence'] })),
          isLoading: false,
        }),
      },
      queryDecisionModels: { useQuery: () => ({ data: decisionModels, isLoading: false }) },
      updateAgent: {
        useMutation: () => ({
          mutate: (input: Record<string, unknown>, callbacks?: { onSuccess?: () => void }) => {
            updateCalls.push(input);
            callbacks?.onSuccess?.();
          },
        }),
      },
    },
  },
}));

async function withConfig(run: (context: { container: HTMLDivElement; render: (agent: Record<string, unknown>) => Promise<void> }) => Promise<void>) {
  updateCalls = [];
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await run({
      container,
      render: async (agent) => {
        await act(async () =>
          root.render(
            <MemoryRouter>
              <ConfigTab agent={agent as never} />
            </MemoryRouter>,
          ),
        );
      },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
}

it('does not expose legacy execution strategy or decision controls on the agent config tab (ACP-UI)', async () => {
  await withConfig(async ({ container, render }) => {
    await render(baseAgent);
    expect(container.querySelector('[aria-label="Execution strategy"]')).toBeNull();
    expect(container.querySelector('[aria-label="Fast decision model"]')).toBeNull();
    expect(container.querySelector('[aria-label="Primary engine"]')).toBeNull();
    expect(updateCalls).toEqual([]);
  });
});

it('does not expose legacy shadow and authority edits as a competing execution path (ACP-UI)', async () => {
  await withConfig(async ({ container, render }) => {
    await render({ ...baseAgent, decisionMode: 'shadow', decisionModelId: decisionModels[1].id });
    expect(container.querySelector('[aria-label="Fast decision model"]')).toBeNull();
    expect(container.querySelector('[aria-label="Cognitive preset"]')).toBeNull();
    expect(container.querySelector('[aria-label="Use legacy settings"]')).toBeNull();
    // Agent Hooks moved to the AgentRuntimeSection; ConfigTab surfaces context-injection controls instead.
    expect(container.textContent).toContain('Context injection');
    expect(container.textContent).not.toContain('Runtime context tools');
    expect(updateCalls).toEqual([]);
  });
});
