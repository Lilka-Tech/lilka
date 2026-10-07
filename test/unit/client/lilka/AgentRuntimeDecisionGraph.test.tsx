import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { setUiLanguage, UI_LANGUAGE, t as uiText } from '@/client/lilka/i18n';

let writes: Array<Record<string, unknown>> = [];
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      agentRouter: {
        invalidate: async () => undefined,
        queryAgentsByProject: { invalidate: async () => undefined },
      },
    }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          isLoading: false,
          data: [
            {
              id: 'choice-model',
              name: 'Laya typed',
              interactionKind: 'choice',
            },
            { id: 'text-model', name: 'Text model', interactionKind: 'generative' },
            {
              id: 'jev-opencode',
              interactionKind: 'generative',
              name: 'jev-1.13-free',
              provider: { name: 'opencode' },
            },
          ],
        }),
      },
    },
    acpRouter: {
      queryAcpProviders: {
        useQuery: () => ({
          data: [{ id: 'acp-provider', name: 'Cursor ACP', command: 'cursor' }],
        }),
      },
    },
    // Agent hooks list is loaded through the hooks router; keep it inert for this UI test.
    hookRouter: { list: { useQuery: () => ({ data: [], isLoading: false }) } },
    agentRouter: {
      queryAgentEffectiveRuntime: {
        useQuery: () => ({ data: null, refetch: async () => undefined }),
      },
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
    crypto: globalThis.crypto,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { AgentRuntimeSection } = await import('@/client/lilka/features/workshop/editors/agents/AgentRuntimeSection');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  writes = [];
  // These UI assertions match Portuguese copy, so pin the locale for deterministic aria-labels,
  // then restore it so the shared test process is not left in pt for other files.
  const previousLanguage = UI_LANGUAGE;
  setUiLanguage('pt');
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
          embedded
        />,
      ),
    );
    await test(root, browser);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
    setUiLanguage(previousLanguage);
  }
}

async function select(root: HTMLDivElement, browser: Window, label: string, value: string) {
  const element = root.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
}

async function expandModelPicker(root: HTMLDivElement) {
  const details = root.querySelector<HTMLDetailsElement>('.lk-model-picker-details');
  if (!details || details.open) return;
  const summary = details.querySelector('summary');
  if (!summary) return;
  await act(async () => summary.click());
}

/** Clicks a model option button in the list-based picker, matched by its visible model name. */
async function pickModel(root: HTMLDivElement, modelName: string) {
  await expandModelPicker(root);
  const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
  const option = [...list.querySelectorAll('button')].find((button) => button.querySelector('.lk-model-picker__option-name')?.textContent === modelName);
  if (!option) throw new Error(`Model option not found: ${modelName}`);
  await act(async () => option.click());
}

it('offers System 1 and System 2; ACP is a System 2 backend', async () =>
  mount(async (root, browser) => {
    const cognitive = root.querySelector<HTMLSelectElement>(`[aria-label="${uiText('agentRuntime.selector.executionType')}"]`)!;
    expect([...cognitive.querySelectorAll('option')].map((option) => option.value)).toEqual(['system1', 'system2']);
    await select(root, browser, uiText('agentRuntime.selector.executionType'), 'system2');
    const system2Backend = root.querySelector<HTMLSelectElement>(`[aria-label="${uiText('agentRuntime.selector.system2Backend')}"]`)!;
    expect([...system2Backend.querySelectorAll('option')].map((option) => option.value)).toEqual(['model', 'acp']);
  }, false));

it('lists only choice models in System 1 and persists only the model backend', async () =>
  mount(async (root, browser) => {
    // A generative-primary (empty) agent starts on System 2; switch to System 1 to see choice models.
    await select(root, browser, uiText('agentRuntime.selector.executionType'), 'system1');
    await expandModelPicker(root);
    const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
    const names = [...list.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).toContain('Laya typed');
    expect(names).not.toContain('Text model');
    expect(names).not.toContain('jev-1.13-free');
    await pickModel(root, 'Laya typed');
    expect(writes.at(-1)).toMatchObject({
      executionSequence: [{ type: 'model', id: 'choice-model' }],
    });
  }, false));

it('lists only generative models in System 2', async () =>
  mount(async (root) => {
    await expandModelPicker(root);
    const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
    const names = [...list.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).toContain('Text model');
    expect(names).toContain('jev-1.13-free');
    expect(names).not.toContain('Laya typed');
  }, false));

it('cannot add a fallback of a different type than the primary', async () =>
  mount(async (root) => {
    await expandModelPicker(root);
    const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
    const names = [...list.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).not.toContain('Text model');
    expect(names).not.toContain('jev-1.13-free');
  }));

it('permits switching a model Agent to ACP', async () =>
  mount(async (root, browser) => {
    await select(root, browser, uiText('agentRuntime.selector.executionType'), 'system2');
    await select(root, browser, uiText('agentRuntime.selector.system2Backend'), 'acp');
    await select(root, browser, uiText('agentRuntime.selector.acpLabel'), 'acp-provider');
    expect(writes.at(-1)).toMatchObject({
      executionSequence: [{ type: 'acp', id: 'acp-provider' }],
    });
    expect(root.textContent).toContain(uiText('agentRuntime.selector.acpFallbackLabel'));
  }));

it('lets the user add a primary model and an ordered fallback of the same type', async () =>
  mount(async (root) => {
    // Empty agent defaults to System 2; both generative models can form primary + fallback.
    await pickModel(root, 'Text model');
    expect(writes.at(-1)).toMatchObject({
      executionSequence: [{ type: 'model', id: 'text-model' }],
    });
    await pickModel(root, 'jev-1.13-free');
    expect(writes.at(-1)).toMatchObject({
      executionSequence: [
        { type: 'model', id: 'text-model' },
        { type: 'model', id: 'jev-opencode' },
      ],
      fallbackModelIds: ['jev-opencode'],
    });
  }, false));

it('describes the selected model backend without claiming typed decisions', async () =>
  mount(async (root) => {
    await pickModel(root, 'jev-1.13-free');
    expect(root.textContent).toContain('jev-1.13-free');
    expect(root.textContent).not.toContain('interface tipada de decisão');
  }, false));

it('does not render the effective-configuration status text', async () =>
  mount(async (root) => {
    expect(root.textContent).not.toContain('Configuração efetiva carregada');
  }));
