import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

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
  ioProfile: null,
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
      cognitiveEngines: { useQuery: () => ({ data: [], isLoading: false }) },
      queryDecisionModels: { useQuery: () => ({ data: [], isLoading: false }) },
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

it('surfaces the Specialized I/O section with output contract preview', async () => {
  await withConfig(async ({ container, render }) => {
    await render({
      ...baseAgent,
      ioProfile: { version: 1, outputContract: { id: 'context-compression', version: 1 } },
    });
    expect(container.textContent).toContain('Specialized I/O');
    const hint = container.querySelector('[data-output-contract="context-compression"]');
    expect(hint?.textContent).toContain('Output contract: context-compression (v1)');
    expect(container.querySelector('a[href*="adr-specialized-agents-v2-m1"]')).not.toBeNull();
  });
});

async function setTextareaValue(container: HTMLDivElement, label: string, value: string) {
  const browser = globalThis.window as unknown as Window;
  const control = container.querySelector(`[aria-label="${label}"]`) as HTMLTextAreaElement;
  const prototype = browser.HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
  control.dispatchEvent(new browser.Event('input', { bubbles: true }));
}

it('validates ioProfile JSON client-side before enqueueing updates', async () => {
  await withConfig(async ({ container, render }) => {
    await render(baseAgent);
    await act(async () => {
      [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Specialized I/O'))?.click();
    });
    await act(async () => setTextareaValue(container, 'I/O profile (JSON)', '{not-json'));
    expect(container.querySelector('[data-io-profile-error="true"]')?.textContent).toContain('Invalid JSON');
    expect(updateCalls).toEqual([]);

    await act(async () => setTextareaValue(container, 'I/O profile (JSON)', JSON.stringify({ version: 0 })));
    expect(container.querySelector('[data-io-profile-error="true"]')?.textContent).toContain('AgentIoProfileSchema');
    expect(updateCalls).toEqual([]);

    const profile = { version: 1, outputContract: { id: 'context-compression', version: 1 } };
    await act(async () => setTextareaValue(container, 'I/O profile (JSON)', JSON.stringify(profile)));
    expect(container.querySelector('[data-io-profile-error="true"]')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(
      updateCalls.some((call) => call.ioProfile && (call.ioProfile as { outputContract?: { id: string } }).outputContract?.id === 'context-compression'),
    ).toBe(true);
  });
});
