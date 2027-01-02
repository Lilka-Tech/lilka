import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const agentId = '20000000-0000-4000-8000-000000000004';
const baseAgent = {
  id: agentId,
  type: 'internal',
  name: 'Writer',
  description: '',
  scopeType: 'project',
  scopeProjectId: '20000000-0000-4000-8000-000000000006',
  executionSequence: [{ type: 'model', id: '20000000-0000-4000-8000-000000000001', name: 'Local writer', provider: { id: 'p', name: 'Local' } }],
  contextStrategy: 'sliding-window',
  toolCallPermissions: [],
  knowledgeLabIds: [],
  knowledgeLabs: [],
  injectSkillMarkdown: false,
  cognitivePolicy: null,
};
let mutations: Array<Record<string, unknown>> = [];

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
    knowledgeLabsRouter: { queryLabs: { useQuery: () => ({ data: [] }) } },
    systemBehaviorRouter: { querySystemBehaviors: { useQuery: () => ({ data: [] }) } },
    agentRouter: {
      updateAgent: {
        useMutation: () => ({
          mutate: (input: Record<string, unknown>, callbacks?: { onSuccess?: () => void }) => {
            mutations.push(input);
            callbacks?.onSuccess?.();
          },
        }),
      },
    },
  },
}));

async function withConfig(run: (context: { container: HTMLDivElement; render: (agent: Record<string, unknown>) => Promise<void> }) => Promise<void>) {
  mutations = [];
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

it('does not expose the legacy composition editor and surfaces context injection controls', async () => {
  await withConfig(async ({ container, render }) => {
    await render(baseAgent);
    expect(container.querySelector('[aria-label="Primary engine"]')).toBeNull();
    // Agent Hooks moved to the AgentRuntimeSection; ConfigTab surfaces context-injection controls instead.
    expect(container.textContent).toContain('Context injection');
    expect(container.textContent).toContain('Knowledge Labs');
    expect(container.textContent).not.toContain('Runtime context tools');
    expect(container.textContent).not.toContain('Harness → Behaviors');
    expect(mutations).toEqual([]);
  });
});

it('toggles Generative UI (A2UI) in Context injection and persists via updateAgent', async () => {
  await withConfig(async ({ container, render }) => {
    await render({ ...baseAgent, generativeUiEnabled: true });
    const toggle = container.querySelector('button[role="switch"][aria-label="Generative UI (A2UI)"]') as HTMLButtonElement | null;
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(mutations).toContainEqual({ id: agentId, generativeUiEnabled: false });
  });
});

it('respects generativeUiEnabled=false and resyncs toggle state when switching agents', async () => {
  await withConfig(async ({ container, render }) => {
    await render({ ...baseAgent, id: '20000000-0000-4000-8000-000000000010', generativeUiEnabled: false });
    const toggle = () => container.querySelector('button[role="switch"][aria-label="Generative UI (A2UI)"]') as HTMLButtonElement | null;
    expect(toggle()?.getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      toggle()?.click();
    });
    expect(toggle()?.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(mutations).toContainEqual({ id: '20000000-0000-4000-8000-000000000010', generativeUiEnabled: true });

    await render({ ...baseAgent, id: '20000000-0000-4000-8000-000000000011', generativeUiEnabled: false });
    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
  });
});

it('hides System 2 sections and renders ExplorationControlsSection for System 1 agents without a pinned model', async () => {
  await withConfig(async ({ container, render }) => {
    await render({ ...baseAgent, cognitiveKind: 'system1', model: null, executionSequence: [] });
    expect(container.querySelector('[data-exploration-controls-section="true"]')).not.toBeNull();
    const headings = [...container.querySelectorAll('h2, h3, button[aria-expanded]')].map((el) => el.textContent ?? '');
    expect(headings.some((t) => t.includes('Context injection'))).toBe(false);
    expect(headings.some((t) => t.includes('Specialized I/O'))).toBe(false);
    expect(headings.some((t) => t.includes('Knowledge Labs'))).toBe(false);
    expect(headings.some((t) => t.includes('Sliding window'))).toBe(false);
    expect(headings.some((t) => t.includes('Parameters'))).toBe(false);
    expect(container.textContent).not.toContain('Sliding window');
    expect(container.textContent).not.toContain('Temperature');
  });
});
