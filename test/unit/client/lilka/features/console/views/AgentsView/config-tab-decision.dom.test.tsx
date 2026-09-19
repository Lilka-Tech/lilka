import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const decisionModels = [
  { id: 'model-fake', name: 'Fake', backendKind: 'fake' },
  { id: 'model-jev', name: 'Jev', backendKind: 'jev' },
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
} as never;

let updateCalls: Array<Record<string, unknown>>;

mock.module('@/client/lilka/service', () => ({
  // Stubs below satisfy static named-export resolution for modules transitively pulled in
  // through the `@/client/lilka/hooks` barrel (useAgencyKanban/useProjects -> AuthContext /
  // ProjectSyncOrchestrator). They are never invoked by ConfigTab itself.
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
      cognitiveEngines: { useQuery: () => ({ data: [], isLoading: false }) },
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

async function expandDecisionModelCard(container: HTMLElement) {
  const toggle = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('Fast decision model')) as HTMLButtonElement;
  expect(toggle).toBeTruthy();
  await act(async () => {
    toggle.click();
  });
}

async function withDom<T>(run: (browser: Window) => Promise<T>): Promise<T> {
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
  try {
    return await run(browser);
  } finally {
    browser.happyDOM.abort();
  }
}

it('renders "None" by default and lists the decision model catalog in the selector', async () => {
  updateCalls = [];
  await withDom(async () => {
    const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ConfigTab agent={baseAgent} />
          </MemoryRouter>,
        ),
      );
      await expandDecisionModelCard(container);
      const select = container.querySelector('select[aria-label="Fast decision model"]') as HTMLSelectElement;
      expect(select).not.toBeNull();
      expect(select.value).toBe('none');
      const optionLabels = [...select.querySelectorAll('option')].map((option) => option.textContent);
      expect(optionLabels).toEqual(['None', 'Fake', 'Jev']);
      // No model selected: mode toggle and policy JSON are not shown.
      expect(container.textContent).not.toContain('Shadow');
      expect(container.textContent).not.toContain('Authority');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

it('changing the decision model to a catalog entry defaults mode to shadow and persists both fields', async () => {
  updateCalls = [];
  await withDom(async (browser) => {
    const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ConfigTab agent={baseAgent} />
          </MemoryRouter>,
        ),
      );
      await expandDecisionModelCard(container);
      const select = container.querySelector('select[aria-label="Fast decision model"]') as HTMLSelectElement;
      await act(async () => {
        select.value = 'model-fake';
        select.dispatchEvent(new browser.Event('change', { bubbles: true }) as unknown as Event);
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 850));
      });

      expect(updateCalls.some((call) => call.decisionModelId === 'model-fake')).toBe(true);
      expect(updateCalls.some((call) => call.decisionMode === 'shadow')).toBe(true);
      expect(container.textContent).toContain('Shadow');
      expect(container.textContent).toContain('Authority');

      const authorityButton = [...container.querySelectorAll('button')].find((btn) => btn.textContent === 'Authority') as HTMLButtonElement;
      expect(authorityButton).toBeTruthy();
      await act(async () => {
        authorityButton.click();
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 850));
      });

      expect(updateCalls.some((call) => call.decisionMode === 'authority')).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

it('selecting "None" again resets mode to none and hides the advanced policy editor', async () => {
  updateCalls = [];
  await withDom(async (browser) => {
    const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const configuredAgent = { ...baseAgent, decisionModelId: 'model-jev', decisionMode: 'authority' } as never;
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ConfigTab agent={configuredAgent} />
          </MemoryRouter>,
        ),
      );
      await expandDecisionModelCard(container);
      expect(container.textContent).toContain('Authority');

      const select = container.querySelector('select[aria-label="Fast decision model"]') as HTMLSelectElement;
      await act(async () => {
        select.value = 'none';
        select.dispatchEvent(new browser.Event('change', { bubbles: true }) as unknown as Event);
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 850));
      });

      expect(updateCalls.some((call) => call.decisionModelId === null)).toBe(true);
      expect(updateCalls.some((call) => call.decisionMode === 'none')).toBe(true);
      expect(container.textContent).not.toContain('Shadow');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

it('offers all four strategies, persists the selected controller, and explains closed execution and remote-loop requirements (CRP-18/28)', async () => {
  updateCalls = [];
  await withDom(async (browser) => {
    const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ConfigTab agent={baseAgent} />
          </MemoryRouter>,
        ),
      );
      await expandDecisionModelCard(container);
      const select = container.querySelector('select[aria-label="Execution strategy"]') as HTMLSelectElement;
      expect(select.value).toBe('system_2_only');
      expect([...select.options].map((option) => [option.value, option.textContent])).toEqual([
        ['system_2_only', 'System 2 Only'],
        ['system_1_first', 'System 1 First'],
        ['system_2_first', 'System 2 First'],
        ['system_1_only', 'System 1 Only'],
      ]);
      for (const value of ['system_1_first', 'system_2_first', 'system_2_only', 'system_1_only']) {
        await act(async () => {
          select.value = value;
          select.dispatchEvent(new browser.Event('change', { bubbles: true }) as unknown as Event);
        });
        if (value === 'system_1_first') {
          expect(container.textContent).toContain('System 1 First requires a decision model in authority mode.');
          expect(container.textContent).toContain('ACP and Copilot use System 2 First');
        }
        if (value === 'system_1_only') {
          expect(container.textContent).toContain('System 1 Only never calls System 2.');
          expect(container.textContent).toContain('Requires a decision model in authority mode.');
          expect(container.textContent).toContain('Open generation, ACP and Copilot are unsupported; execution stops explicitly.');
          expect(container.textContent).not.toContain('Without a backend, execution uses System 2 Only');
          expect(container.textContent).not.toContain('ACP and Copilot use System 2 First');
        }
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 850));
        });
        expect(updateCalls.at(-1)?.executionStrategy).toBe(value);
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

it('resets the decision configuration when switching agents without saving stale values', async () => {
  updateCalls = [];
  await withDom(async () => {
    const { ConfigTab } = await import('@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const configured = {
      ...baseAgent,
      executionStrategy: 'system_1_first',
      decisionModelId: 'model-jev',
      decisionMode: 'authority',
      decisionPolicy: { thresholds: { default: 0.9 } },
    } as never;
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ConfigTab agent={configured} />
          </MemoryRouter>,
        ),
      );
      await expandDecisionModelCard(container);
      expect((container.querySelector('select[aria-label="Execution strategy"]') as HTMLSelectElement).value).toBe('system_1_first');
      expect((container.querySelector('select[aria-label="Fast decision model"]') as HTMLSelectElement).value).toBe('model-jev');
      await act(async () =>
        root.render(
          <MemoryRouter>
            <ConfigTab agent={{ ...baseAgent, id: 'agent-2' } as never} />
          </MemoryRouter>,
        ),
      );
      expect((container.querySelector('select[aria-label="Execution strategy"]') as HTMLSelectElement).value).toBe('system_2_only');
      expect((container.querySelector('select[aria-label="Fast decision model"]') as HTMLSelectElement).value).toBe('none');
      expect(container.textContent).not.toContain('Authority');
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 850));
      });
      expect(updateCalls).toEqual([]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
