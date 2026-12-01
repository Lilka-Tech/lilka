import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let createCalls: Array<Record<string, unknown>> = [];
const modelId = '20000000-0000-4000-8000-000000000002';
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      agentRouter: { queryAgents: { invalidate: async () => undefined }, queryAgentsByProject: { invalidate: async () => undefined } },
      projectRouter: { queryProjectById: { invalidate: async () => undefined }, queryProjects: { invalidate: async () => undefined } },
    }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: [
            { id: modelId, name: 'Jev', interactionKind: 'choice' },
            { id: 'generative', name: 'Writer', interactionKind: 'generative' },
          ],
        }),
      },
    },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [] }) } },
    freeSetupRouter: { describeFreeSetup: { useQuery: () => ({ data: undefined }) } },
    agentRouter: {
      createAgent: {
        useMutation: ({ onSuccess }: { onSuccess: (agent: { id: string }) => void }) => ({
          isPending: false,
          mutate: (input: Record<string, unknown>) => {
            createCalls.push(input);
            onSuccess({ id: 'new-agent' });
          },
        }),
      },
    },
  },
}));

async function mount(
  run: (ui: {
    root: HTMLDivElement;
    selectModel: (id: string) => Promise<void>;
    submit: () => Promise<void>;
    created: () => Array<[string, string | undefined]>;
  }) => Promise<void>,
) {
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
  const { createRoot } = await import('react-dom/client');
  const { NewAgentDialog } = await import('@/client/lilka/features/console/views/AgentsView/NewAgentDialog');
  const root = document.createElement('div');
  document.body.append(root);
  const reactRoot = createRoot(root);
  const created: Array<[string, string | undefined]> = [];
  createCalls = [];
  const select = async (label: string, value: string) => {
    const field = root.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement;
    expect(field).toBeDefined();
    await act(async () => {
      field.value = value;
      field.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
  };
  try {
    await act(async () =>
      reactRoot.render(<NewAgentDialog scopeProjectId="project-1" onCreated={(id, section) => created.push([id, section])} onClose={() => undefined} />),
    );
    await run({
      root,
      selectModel: async (id) => {
        await select('Initial backend (optional)', 'model');
        await select('Select a model', id);
      },
      submit: async () => {
        const name = root.querySelector('input') as HTMLInputElement;
        await act(async () => {
          Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set?.call(name, 'New agent');
          name.dispatchEvent(new browser.Event('input', { bubbles: true }));
        });
        await act(async () => root.querySelector('form')?.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true })));
        expect(root.querySelector('[role="alert"]')?.textContent ?? '').toBe('');
      },
      created: () => created,
    });
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

it('does not embed a preset diagram in the dialog — the Decision is edited in the Runtime editor (CSOL-21)', async () =>
  mount(async ({ root, selectModel }) => {
    await selectModel(modelId);
    // Decision Card v2 (Phase G): the System 1 Decision is no longer previewed/edited in the
    // creation dialog. The agent is born with the embedded single-Decision preset and edited
    // in its own Runtime editor, so the dialog shows neither a preview nor an editor toolbar.
    expect(root.querySelector('[aria-label="System 1 preset preview"]')).toBeNull();
    expect(root.querySelector('[aria-label="Decision diagram"]')).toBeNull();
    expect(root.querySelector('[aria-label="Add decision step"]')).toBeNull();
  }));

it('creates a System 1 Agent and opens its identity section (CSOL-01/21)', async () =>
  mount(async ({ selectModel, submit, created }) => {
    await selectModel(modelId);
    await submit();
    expect(createCalls[0]).toMatchObject({ executionSequence: [{ type: 'model', id: modelId }], scopeProjectId: 'project-1' });
    expect(created()).toEqual([['new-agent', 'identity']]);
  }));

it('keeps generative creation without a System 1 preview or Runtime redirect (CSOL-21)', async () =>
  mount(async ({ root, selectModel, submit, created }) => {
    await selectModel('generative');
    expect(root.querySelector('[aria-label="System 1 preset preview"]')).toBeNull();
    await submit();
    expect(created()).toEqual([['new-agent', undefined]]);
  }));
