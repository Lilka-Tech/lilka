import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let writes: Array<Record<string, unknown>> = [];
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ agentRouter: { queryAgentsByProject: { invalidate: async () => undefined } } }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: [
            { id: 'choice-model', name: 'Laya typed' },
            { id: 'text-model', name: 'Text model' },
            { id: 'jev-opencode', name: 'jev-1.13-free', provider: { name: 'opencode' } },
          ],
        }),
      },
    },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [{ id: 'acp-provider', name: 'Cursor ACP', command: 'cursor' }] }) } },
    // Agent hooks list is loaded through the hooks router; keep it inert for this UI test.
    hookRouter: { list: { useQuery: () => ({ data: [], isLoading: false }) } },
    agentRouter: {
      queryAgentEffectiveRuntime: { useQuery: () => ({ data: null, refetch: async () => undefined }) },
      updateAgent: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: Record<string, unknown>) => {
            writes.push(input);
            return {};
          },
        }),
      },
    },
  },
}));
mock.module('@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix', () => ({ AgentRuntimeMatrix: () => null }));

async function mount(test: (root: HTMLDivElement, browser: Window) => Promise<void>, model = true) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { AgentRuntimeSection } = await import('@/client/lilka/features/workshop/editors/agents/AgentRuntimeSection');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  writes = [];
  try {
    await act(async () =>
      app.render(
        <AgentRuntimeSection
          agent={
            {
              id: 'agent-1',
              model: model ? { id: 'choice-model' } : null,
              executionSequence: model ? [{ type: 'model', id: 'choice-model' }] : [],
            } as never
          }
          projectId="project-1"
        />,
      ),
    );
    await test(root, browser);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

async function select(root: HTMLDivElement, browser: Window, label: string, value: string) {
  const element = root.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
}

it('keeps all models selectable and persists only the model backend', async () =>
  mount(async (root, browser) => {
    const models = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de execução"]')!;
    expect([...models.options].map((item) => item.value)).toContain('text-model');
    await select(root, browser, 'Modelo de execução', 'choice-model');
    expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'model', id: 'choice-model' }] });
    // Cognitive strategy controls no longer live on the Agent surface — lifecycle is configured via Hooks.
    expect(root.querySelector('[aria-label="Engine System 1"]')).toBeNull();
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
  }, false));

it('permits switching a model Agent to ACP', async () =>
  mount(async (root, browser) => {
    await select(root, browser, 'Tipo de execução', 'acp');
    await select(root, browser, 'Provedor ACP', 'acp-provider');
    expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'acp', id: 'acp-provider' }] });
    expect(root.querySelector('[aria-label="Modelo de execução"]')).toBeNull();
    expect(root.querySelector('[aria-label="Engine System 1"]')).toBeNull();
  }));

it('describes the selected model backend without claiming typed decisions', async () =>
  mount(async (root, browser) => {
    await select(root, browser, 'Modelo de execução', 'jev-opencode');
    expect(root.textContent).toContain('jev-1.13-free');
    expect(root.textContent).not.toContain('interface tipada de decisão');
    expect(root.querySelector('[aria-label="Engine System 1"]')).toBeNull();
  }));
