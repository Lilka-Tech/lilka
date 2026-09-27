import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let writes: Array<Record<string, unknown>> = [];
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      agentRouter: { queryAgentsByProject: { invalidate: async () => undefined } },
      decisionEngineRouter: { list: { invalidate: async () => undefined } },
    }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: [
            { id: 'choice-model', name: 'Laya typed', interactionKind: 'choice' },
            { id: 'text-model', name: 'Text model' },
            { id: 'jev-opencode', name: 'jev-1.13-free', provider: { name: 'opencode' } },
          ],
        }),
      },
    },
    decisionEngineRouter: {
      list: {
        useQuery: () => ({
          isLoading: false,
          data: [
            { id: 'engine-default', name: 'System 1 padrão', description: 'Fluxo padrão', isDefault: true },
            { id: 'engine-custom', name: 'Triagem rápida', description: 'Fluxo custom', isDefault: false },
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

/** Clicks a model option button in the list-based picker, matched by its visible model name. */
async function pickModel(root: HTMLDivElement, modelName: string) {
  const list = root.querySelector<HTMLUListElement>('[aria-label="Modelos disponíveis"]')!;
  const option = [...list.querySelectorAll('button')].find((button) => button.querySelector('.lk-model-picker__option-name')?.textContent === modelName);
  if (!option) throw new Error(`Model option not found: ${modelName}`);
  await act(async () => option.click());
}

/** Clicks an engine option in the engine picker, matched by the leading text of its visible name. */
async function pickEngine(root: HTMLDivElement, engineName: string) {
  const list = root.querySelector<HTMLUListElement>('[aria-label="Engines disponíveis"]')!;
  const option = [...list.querySelectorAll('button')].find((button) =>
    button.querySelector('.lk-model-picker__option-name')?.textContent?.startsWith(engineName),
  );
  if (!option) throw new Error(`Engine option not found: ${engineName}`);
  await act(async () => option.click());
}

it('keeps all models filterable in the list and persists only the model backend', async () =>
  mount(async (root) => {
    const list = root.querySelector<HTMLUListElement>('[aria-label="Modelos disponíveis"]')!;
    const names = [...list.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).toContain('Text model');
    await pickModel(root, 'Laya typed');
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
    expect(root.querySelector('[aria-label="Modelos disponíveis"]')).toBeNull();
    expect(root.querySelector('[aria-label="Engine de decisão"]')).toBeNull();
  }));

it('lets the user add a primary model and an ordered fallback', async () =>
  mount(async (root) => {
    await pickModel(root, 'Laya typed');
    expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'model', id: 'choice-model' }] });
    await pickModel(root, 'Text model');
    expect(writes.at(-1)).toMatchObject({
      executionSequence: [
        { type: 'model', id: 'choice-model' },
        { type: 'model', id: 'text-model' },
      ],
      fallbackModelIds: ['text-model'],
    });
  }, false));

it('describes the selected model backend without claiming typed decisions', async () =>
  mount(async (root) => {
    await pickModel(root, 'jev-1.13-free');
    expect(root.textContent).toContain('jev-1.13-free');
    expect(root.textContent).not.toContain('interface tipada de decisão');
    expect(root.querySelector('[aria-label="Engine de decisão"]')).toBeNull();
  }, false));

it('surfaces a filterable engine picker for a System 1 model and persists the chosen engine', async () =>
  mount(async (root) => {
    // The agent starts on the System 1 (choice) model, so the engine picker is shown.
    const picker = root.querySelector('[aria-label="Engine de decisão"]')!;
    expect(picker).not.toBeNull();
    // The default engine is pre-selected.
    expect(picker.querySelector('.lk-model-picker__selected-name')?.textContent).toContain('System 1 padrão');
    await pickEngine(root, 'Triagem rápida');
    expect(writes.at(-1)).toMatchObject({ decisionEngineId: 'engine-custom' });
  }));

it('does not render the effective-configuration status text', async () =>
  mount(async (root) => {
    expect(root.textContent).not.toContain('Configuração efetiva carregada');
  }));
