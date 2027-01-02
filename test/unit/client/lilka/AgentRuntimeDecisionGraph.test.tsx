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
        queryAgents: { invalidate: async () => undefined },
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
            { id: 'custom-model', name: 'My fallback route', interactionKind: 'generative', provider: { name: 'custom-models' } },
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
    providerRouter: {
      queryProviders: {
        useQuery: () => ({
          data: [
            {
              id: 'opencode-provider',
              name: 'opencode',
              credentials: [
                { id: 'key-y', name: 'Work', configured: true },
                { id: 'key-z', name: 'Personal', configured: true },
              ],
            },
          ],
        }),
      },
    },
    freeSetupRouter: { describeFreeSetup: { useQuery: () => ({ data: null }) } },
    userSettingsRouter: { queryUserSettings: { useQuery: () => ({ data: undefined, isLoading: false }) } },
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
  test: (root: HTMLDivElement, browser: Window) => Promise<void>,
  model = true,
  legacy = false,
  cognitiveKind: 'system1' | 'system2' = 'system2',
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
              cognitiveKind,
              model: model ? { id: 'choice-model' } : null,
              executionSequence: legacy
                ? [
                    { type: 'model', id: 'jev-opencode', credentialId: 'key-y' },
                    { type: 'model', id: 'text-model' },
                  ]
                : model
                  ? [{ type: 'model', id: 'choice-model' }]
                  : [],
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
  const element = root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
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

it('offers model and ACP backends without fallback controls', async () =>
  mount(async (root) => {
    const backend = root.querySelector<HTMLSelectElement>(`[aria-label="${uiText('agentRuntime.selector.executionType')}"]`)!;
    expect([...backend.options].map((option) => option.value)).toEqual(['model', 'acp']);
    expect(root.querySelector('.lk-model-picker__fallbacks')).toBeNull();
    expect(writes).toEqual([]);
  }, false));

it('replaces the selected model instead of appending fallbacks', async () =>
  mount(async (root) => {
    await pickModel(root, 'Text model');
    await pickModel(root, 'jev-1.13-free');
    expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [{ type: 'model', id: 'jev-opencode' }] });
  }, false));

it('persists the explicitly selected provider key', async () =>
  mount(async (root, browser) => {
    await pickModel(root, 'jev-1.13-free');
    await select(root, browser, uiText('agentRuntime.singleModel.credential'), 'key-z');
    expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [{ type: 'model', id: 'jev-opencode', credentialId: 'key-z' }] });
  }, false));

it('preserves a legacy fallback sequence until explicit model or ACP selection', async () =>
  mount(
    async (root, browser) => {
      expect(writes).toEqual([]);
      expect(root.textContent).toContain(uiText('agentRuntime.singleModel.legacySequence'));
      await select(root, browser, uiText('agentRuntime.selector.executionType'), 'acp');
      expect(writes).toEqual([]);
      await select(root, browser, uiText('agentRuntime.selector.acpLabel'), 'acp-provider');
      expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [{ type: 'acp', id: 'acp-provider' }] });
      expect(root.textContent).not.toContain(uiText('agentRuntime.singleModel.legacySequence'));
    },
    true,
    true,
  ));

it('does not offer choice models as generative executors', async () =>
  mount(async (root) => {
    const names = [...root.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).toContain('Text model');
    expect(names).not.toContain('Laya typed');
  }, false));

it('selects a custom model as one execution entry', async () =>
  mount(async (root) => {
    await pickModel(root, 'My fallback route');
    expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [{ type: 'model', id: 'custom-model' }] });
    expect(root.querySelector('#agent-runtime-credential')).toBeNull();
  }, false));

it('selects the primary provider key without carrying the previous key', async () =>
  mount(
    async (root, browser) => {
      await select(root, browser, uiText('agentRuntime.singleModel.credential'), '');
      expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [{ type: 'model', id: 'jev-opencode' }] });
    },
    true,
    true,
  ));

it('switches cognitive mode to System 1, hides ACP/capability slots, and exposes only choice models + inherit default', async () =>
  mount(async (root, browser) => {
    await select(root, browser, uiText('agentRuntime.cognitiveKind.label'), 'system1');
    await act(async () => {
      await Promise.resolve();
    });
    expect(writes.at(-1)).toEqual({ id: 'agent-1', cognitiveKind: 'system1', executionSequence: [] });
    expect(root.querySelector('#agent-runtime-backend')).toBeNull();
    expect(root.querySelector('#agent-runtime-system1-picker')).not.toBeNull();
    const names = [...root.querySelectorAll('.lk-model-picker__option-name')].map((node) => node.textContent);
    expect(names).toContain(uiText('agentRuntime.system1.inheritDefault'));
    expect(names).toContain('Laya typed');
    expect(names).not.toContain('Text model');
  }, false));

it('mounts System 1 agent with inherited model label and lets user pin a choice model or reset to inherit', async () =>
  mount(
    async (root) => {
      expect(root.textContent).toContain(uiText('agents.system1.inheritedModelLabel'));
      await pickModel(root, 'Laya typed');
      expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [{ type: 'model', id: 'choice-model' }] });
      const inheritBtn = [...root.querySelectorAll('button.lk-model-picker__option')].find((button) =>
        button.textContent?.includes(uiText('agentRuntime.system1.inheritDefault')),
      ) as HTMLButtonElement;
      await act(async () => inheritBtn.click());
      expect(writes.at(-1)).toEqual({ id: 'agent-1', executionSequence: [] });
    },
    false,
    false,
    'system1',
  ));
