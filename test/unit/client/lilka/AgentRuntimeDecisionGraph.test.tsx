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

async function mount(
  test: (root: HTMLDivElement, browser: Window, refreshGeneration: (generationModelId: string | null) => Promise<void>) => Promise<void>,
  model = true,
) {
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
        />,
      ),
    );
    const refreshGeneration = async (generationModelId: string | null) => {
      await act(async () =>
        app.render(
          <AgentRuntimeSection
            agent={
              {
                id: 'agent-1',
                model: model ? { id: 'choice-model' } : null,
                executionSequence: model ? [{ type: 'model', id: 'choice-model' }] : [],
                generationModelId,
              } as never
            }
            projectId="project-1"
          />,
        ),
      );
    };
    await test(root, browser, refreshGeneration);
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
    // System 2 is not System 1, so no embedded Decision editor.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
  }, false));

it('cannot add a fallback of a different type than the primary', async () =>
  mount(async (root) => {
    await expandModelPicker(root);
    const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
    const names = [...list.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).not.toContain('Text model');
    expect(names).not.toContain('jev-1.13-free');
  }));

it('embeds the single-Decision editor when the model is System 1 and persists decisionGraph edits', async () =>
  mount(async (root, browser) => {
    const section = root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`);
    expect(section).not.toBeNull();
    expect(root.querySelector(`[aria-label="${uiText('decisionFlow.diagram')}"]`)).not.toBeNull();
    expect(root.querySelector(`[role="toolbar"][aria-label="${uiText('decisionFlow.addStep')}"]`)).toBeNull();
    expect(root.querySelector(`[aria-label="${uiText('decisionFlow.problemsLabel')}"]`)).toBeNull();
    const prompt = root.querySelector<HTMLTextAreaElement>(`[aria-label="${uiText('decisionFlow.decisionQuestionPrompt')}"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set?.call(prompt, 'Updated prompt');
      prompt.dispatchEvent(new browser.Event('input', { bubbles: true }));
      prompt.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(writes.at(-1)).toMatchObject({ id: 'agent-1' });
    expect(writes.at(-1)?.decisionGraph).toBeDefined();
  }));

it('shows the Questions & Decision section only for System 1', async () =>
  mount(async (root, browser) => {
    // Starts on System 1 (choice-model primary) → section present.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).not.toBeNull();
    // Switching to System 2 drops the incompatible choice sequence and hides the section.
    await select(root, browser, uiText('agentRuntime.selector.executionType'), 'system2');
    expect(writes.at(-1)).toMatchObject({ executionSequence: [] });
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
  }));

it('permits switching a model Agent to ACP', async () =>
  mount(async (root, browser) => {
    await select(root, browser, uiText('agentRuntime.selector.executionType'), 'system2');
    await select(root, browser, uiText('agentRuntime.selector.system2Backend'), 'acp');
    await select(root, browser, uiText('agentRuntime.selector.acpLabel'), 'acp-provider');
    expect(writes.at(-1)).toMatchObject({
      executionSequence: [{ type: 'acp', id: 'acp-provider' }],
    });
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)).toBeNull();
    // ACP is not System 1 → no embedded Decision editor.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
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
    // jev-1.13-free is generative (no interactionKind) → not System 1, no embedded Decision editor.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
  }, false));

it('does not render the effective-configuration status text', async () =>
  mount(async (root) => {
    expect(root.textContent).not.toContain('Configuração efetiva carregada');
  }));

it('configures a separate optional generative model while preserving the System 1 choice engine', async () =>
  mount(async (root, browser) => {
    expect(root.textContent).toContain('choice actions only');
    const generator = root.querySelector('[aria-label="Default generation model"]') as HTMLSelectElement;
    expect([...generator.options].map((option) => option.value)).not.toContain('choice-model');
    await select(root, browser, 'Default generation model', 'text-model');
    expect(writes.at(-1)).toEqual({ id: 'agent-1', generationModelId: 'text-model' });
    expect(root.textContent).toContain('delegated generate fields');
    expect(root.textContent).toContain('delegated to the configured System 2');
    await select(root, browser, 'Default generation model', '');
    expect(writes.at(-1)).toEqual({ id: 'agent-1', generationModelId: null });
    expect(root.textContent).toContain('choice actions only');
  }));

it('refreshes the generator availability when the saved reference changes on the same Agent', async () =>
  mount(async (root, _browser, refreshGeneration) => {
    await refreshGeneration('text-model');
    expect((root.querySelector('[aria-label="Default generation model"]') as HTMLSelectElement).value).toBe('text-model');
    expect(root.textContent).toContain('delegated generate fields');
    await refreshGeneration(null);
    expect((root.querySelector('[aria-label="Default generation model"]') as HTMLSelectElement).value).toBe('');
    expect(root.textContent).toContain('choice actions only');
  }));
