import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { setUiLanguage, UI_LANGUAGE, t as uiText } from '@/client/lilka/i18n';

let writes: Array<Record<string, unknown>> = [];
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      agentRouter: { queryAgentsByProject: { invalidate: async () => undefined } },
    }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          isLoading: false,
          data: [
            { id: 'choice-model', name: 'Laya typed', interactionKind: 'choice' },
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

/** Clicks a model option button in the list-based picker, matched by its visible model name. */
async function pickModel(root: HTMLDivElement, modelName: string) {
  const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
  const option = [...list.querySelectorAll('button')].find((button) => button.querySelector('.lk-model-picker__option-name')?.textContent === modelName);
  if (!option) throw new Error(`Model option not found: ${modelName}`);
  await act(async () => option.click());
}

it('keeps all models filterable in the list and persists only the model backend', async () =>
  mount(async (root) => {
    const list = root.querySelector<HTMLUListElement>(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)!;
    const names = [...list.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).toContain('Text model');
    // No model chosen yet → the model is not System 1, so no embedded Decision editor.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
    await pickModel(root, 'Laya typed');
    expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'model', id: 'choice-model' }] });
  }, false));

it('embeds the single-Decision editor when the model is System 1 and persists decisionGraph edits', async () =>
  mount(async (root, browser) => {
    // A choice model is System 1: the "Perguntas & Decisão" section with its Decision diagram appears.
    const section = root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`);
    expect(section).not.toBeNull();
    expect(root.querySelector(`[aria-label="${uiText('decisionFlow.diagram')}"]`)).not.toBeNull();
    // The reduced single-Decision toolbar exposes only "Add Decision" (disabled — one already
    // exists in the preset) and the terminal button. No choice/noul/score/group/tool/templates.
    const toolbar = root.querySelector<HTMLElement>(`[role="toolbar"][aria-label="${uiText('decisionFlow.addStep')}"]`)!;
    const buttons = [...toolbar.querySelectorAll('button')];
    expect(buttons).toHaveLength(2);
    const addDecision = buttons.find((button) => button.textContent === uiText('decisionFlow.addDecision'))!;
    expect(addDecision.disabled).toBe(true);
    expect(toolbar.textContent).not.toContain(uiText('decisionFlow.addGroup'));
    expect(root.querySelector(`[aria-label="${uiText('decisionFlow.templatesMenu')}"]`)).toBeNull();
    // Adding a terminal step edits the graph and persists agent.decisionGraph via updateAgent.
    const addTerminal = buttons.find((button) => button !== addDecision)!;
    await act(async () => addTerminal.dispatchEvent(new browser.Event('click', { bubbles: true })));
    expect(writes.at(-1)).toMatchObject({ id: 'agent-1' });
    expect(writes.at(-1)?.decisionGraph).toBeDefined();
  }));

it('permits switching a model Agent to ACP', async () =>
  mount(async (root, browser) => {
    await select(root, browser, uiText('agentRuntime.selector.executionType'), 'acp');
    await select(root, browser, uiText('agentRuntime.selector.acpLabel'), 'acp-provider');
    expect(writes.at(-1)).toMatchObject({ executionSequence: [{ type: 'acp', id: 'acp-provider' }] });
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.models.availableAria')}"]`)).toBeNull();
    // ACP is not System 1 → no embedded Decision editor.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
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
    // jev-1.13-free is generative (no interactionKind) → not System 1, no embedded Decision editor.
    expect(root.querySelector(`[aria-label="${uiText('agentRuntime.decision.title')}"]`)).toBeNull();
  }, false));

it('does not render the effective-configuration status text', async () =>
  mount(async (root) => {
    expect(root.textContent).not.toContain('Configuração efetiva carregada');
  }));
