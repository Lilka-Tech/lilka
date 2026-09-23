import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

let saveCalls: Array<Record<string, unknown>> = [];
let rejectSave = false;
let persisted: DecisionGraphV1;
const invalidate = mock(async () => undefined);
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ agentRouter: { queryAgentsByProject: { invalidate } } }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: [
            { id: 'choice-model', name: 'Local System 1', interactionKind: 'choice', outputModalities: ['decision:choice', 'decision:noul', 'decision:score'] },
            { id: 'text-model', name: 'Generative', interactionKind: 'generative', outputModalities: ['text'] },
            { id: 'jev-opencode', name: 'jev-1.13-free', interactionKind: 'generative', provider: { name: 'opencode' } },
          ],
        }),
      },
    },
    agentRouter: {
      queryAgentEffectiveRuntime: { useQuery: () => ({ data: null, refetch: async () => undefined }) },
      updateAgent: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: { id: string; decisionGraph?: DecisionGraphV1 }) => {
            saveCalls.push(input);
            if (rejectSave) throw new Error('Revision conflict');
            if (input.decisionGraph) persisted = input.decisionGraph;
            return { decisionGraph: persisted };
          },
        }),
      },
    },
  },
}));
mock.module('@/client/lilka/features/hooks', () => ({ ScopedHookConfiguration: () => null }));
mock.module('@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix', () => ({ AgentRuntimeMatrix: () => null }));
const initial = (): DecisionGraphV1 => ({
  version: 1,
  revision: 4,
  entryNodeId: 'question',
  maxSteps: 8,
  maxProviderCalls: 8,
  nodes: [{ id: 'question', kind: 'noul', prompt: 'Finished?', enabled: true, order: 0, threshold: 0.8 }],
  edges: [],
});

async function mount(
  run: (ui: { root: HTMLDivElement; click: (name: string) => Promise<void>; render: () => Promise<void> }) => Promise<void>,
  startingGraph: DecisionGraphV1 | null = initial(),
  hasModel = true,
) {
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
  const reactRoot = createRoot(root);
  let agentGraph = startingGraph;
  persisted = startingGraph ?? initial();
  saveCalls = [];
  rejectSave = false;
  invalidate.mockClear();
  const render = async () =>
    act(async () =>
      reactRoot.render(
        <AgentRuntimeSection
          agent={
            {
              id: 'agent-1',
              decisionGraph: agentGraph,
              model: hasModel ? { id: 'choice-model', interactionKind: 'choice' } : null,
              executionSequence: hasModel ? [{ type: 'model', id: 'choice-model' }] : [],
            } as never
          }
          projectId="project-1"
        />,
      ),
    );
  const click = async (name: string) => {
    const button = [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === name);
    expect(button).toBeDefined();
    await act(async () => button?.click());
  };
  try {
    await render();
    await run({
      root,
      click,
      render: async () => {
        agentGraph = persisted;
        await render();
      },
    });
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

it('saves an edited graph and displays the persisted revision (CSOL-03/18)', async () =>
  mount(async ({ root, click, render }) => {
    await click('Adicionar Encerrar');
    expect(root.textContent).toContain('Unsaved changes');
    await click('Save decision flow');
    expect(saveCalls[0]).toMatchObject({ id: 'agent-1', decisionGraph: { revision: 5, nodes: [{ id: 'question' }, { kind: 'terminal' }] } });
    expect(root.textContent).toContain('Saved revision: 5');
    await render();
    expect(root.querySelectorAll('[aria-label^="terminal "]')).toHaveLength(1);
  }));

it('edits the loop limits in the same saved decision graph', async () =>
  mount(async ({ root, click }) => {
    const limit = root.querySelector<HTMLInputElement>('[aria-label="Máximo de etapas por execução"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(limit.ownerDocument.defaultView?.HTMLInputElement.prototype, 'value')?.set?.call(limit, '12');
      limit.dispatchEvent(new (limit.ownerDocument.defaultView as Window).Event('input', { bubbles: true }));
      limit.dispatchEvent(new (limit.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
    });
    await click('Save decision flow');
    expect(saveCalls.at(-1)).toMatchObject({ decisionGraph: { maxSteps: 12, maxProviderCalls: 8 } });
  }));

it('rejects invalid graph locally with field path and preserves last valid revision (CSOL-15/18)', async () =>
  mount(async ({ root, click }) => {
    await act(async () => (root.querySelector('[aria-label="noul question"]') as HTMLButtonElement).click());
    const prompt = root.querySelector('[aria-label="Question prompt"]') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prompt.ownerDocument.defaultView?.HTMLTextAreaElement.prototype, 'value')?.set?.call(prompt, '');
      prompt.dispatchEvent(new (prompt.ownerDocument.defaultView as Window).Event('input', { bubbles: true }));
    });
    await click('Save decision flow');
    expect(saveCalls).toHaveLength(0);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('nodes.0.prompt');
    expect(root.querySelector('[aria-label="noul question"]')?.getAttribute('aria-invalid')).toBe('true');
    expect(root.textContent).toContain('Saved revision: 4');
    expect(persisted.entryNodeId).toBe('question');
  }));

it('rejects an unsupported Tool edge port at the exact field before saving (CSOL-15)', async () => {
  const graph: DecisionGraphV1 = {
    ...initial(),
    nodes: [
      { id: 'effect', kind: 'tool', toolId: 'safe_search', argumentSource: 'fixed', arguments: {} },
      { id: 'done', kind: 'terminal', result: 'completed' },
    ],
    entryNodeId: 'effect',
    edges: [{ id: 'bad', from: 'effect', port: 'banana', to: 'done', priority: 0, enabled: true }],
  };
  await mount(async ({ root, click }) => {
    await click('Adicionar Encerrar');
    await click('Save decision flow');
    expect(saveCalls).toHaveLength(0);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('edges.0.port');
    await act(async () => (root.querySelector('[aria-label="Route bad"]') as HTMLButtonElement).click());
    expect(root.querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(root.textContent).toContain('Saved revision: 4');
  }, graph);
});

it('keeps the draft and last saved revision when server rejects a save (CSOL-18)', async () =>
  mount(async ({ root, click }) => {
    rejectSave = true;
    await click('Adicionar Encerrar');
    await click('Save decision flow');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Revision conflict');
    expect(root.textContent).toContain('Saved revision: 4');
    expect(root.textContent).toContain('Unsaved changes');
    expect(persisted.nodes).toHaveLength(1);
  }));

it('offers a System 1 decision flow when the selected model has none (CSOL-05)', async () =>
  mount(async ({ root }) => {
    expect(root.textContent).toContain('Criar fluxo de decisão');
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
    expect(saveCalls).toHaveLength(0);
  }, null));

it('configures a model and System 1 flow from an Agent with no runtime', async () =>
  mount(
    async ({ root }) => {
      const model = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de execução"]')!;
      expect(model.value).toBe('');
      expect([...model.options].map((option) => option.value)).toContain('choice-model');
      expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
      await act(async () => {
        model.value = 'choice-model';
        model.dispatchEvent(new (model.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
      });
      expect(saveCalls.at(-1)).toMatchObject({
        modelId: 'choice-model',
        executionSequence: [{ type: 'model', id: 'choice-model' }],
        decisionGraph: { entryNodeId: 'next_action' },
      });
      expect(root.querySelector('[aria-label="Decision flow diagram"]')).not.toBeNull();
    },
    null,
    false,
  ));

it('saves one selected model and hides decision controls for a generative LLM', async () =>
  mount(async ({ root }) => {
    const search = root.querySelector<HTMLInputElement>('#agent-runtime-model-search')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(search.ownerDocument.defaultView?.HTMLInputElement.prototype, 'value')?.set?.call(search, 'Generative');
      search.dispatchEvent(new (search.ownerDocument.defaultView as Window).Event('input', { bubbles: true }));
      search.dispatchEvent(new (search.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
    });
    const model = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de execução"]')!;
    await act(async () => {
      model.value = 'text-model';
      model.dispatchEvent(new (model.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
    });
    expect(saveCalls.at(-1)).toMatchObject({ modelId: 'text-model', executionSequence: [{ type: 'model', id: 'text-model' }] });
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
    expect(root.textContent).not.toContain('Criar fluxo de decisão');
  }));

it('explains why the OpenCode Jev model has no System 1 editor', async () =>
  mount(async ({ root }) => {
    const search = root.querySelector<HTMLInputElement>('#agent-runtime-model-search')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(search.ownerDocument.defaultView?.HTMLInputElement.prototype, 'value')?.set?.call(search, 'jev');
      search.dispatchEvent(new (search.ownerDocument.defaultView as Window).Event('input', { bubbles: true }));
      search.dispatchEvent(new (search.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
    });
    const selector = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de execução"]')!;
    await act(async () => {
      selector.value = 'jev-opencode';
      selector.dispatchEvent(new (selector.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
    });
    expect(root.querySelector('[aria-label="Tipo da engine selecionada"]')?.textContent).toContain('jev-1.13-free (opencode)');
    expect(root.textContent).toContain('não executa o fluxo de decisões System 1');
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
  }));

it('does not clear a saved runtime through the empty selector option', async () =>
  mount(async ({ root }) => {
    const model = root.querySelector<HTMLSelectElement>('[aria-label="Modelo de execução"]')!;
    expect(model.querySelector<HTMLOptionElement>('option[value=""]')?.disabled).toBe(true);
    await act(async () => {
      model.value = '';
      model.dispatchEvent(new (model.ownerDocument.defaultView as Window).Event('change', { bubbles: true }));
    });
    expect(model.value).toBe('choice-model');
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).not.toBeNull();
    expect(saveCalls).toHaveLength(0);
  }));

it('connects a canvas output, saves it, and restores its route (CSOL-09/18)', async () =>
  mount(async ({ root, click, render }) => {
    await click('Adicionar Encerrar');
    const source = root.querySelector('[aria-label="Connect question match"]') as HTMLButtonElement;
    const target = root.querySelector('[aria-label^="terminal "]') as HTMLButtonElement;
    await act(async () => source.click());
    expect(source.getAttribute('aria-pressed')).toBe('true');
    await act(async () => target.click());
    const route = root.querySelector('[aria-label^="Route "]') as HTMLButtonElement;
    expect(route).toBeDefined();
    expect(root.textContent).toContain(`question / match → ${target.getAttribute('aria-label')?.replace('terminal ', '')}`);
    await act(async () => route.click());
    expect(route.getAttribute('aria-pressed')).toBe('true');
    await click('Save decision flow');
    expect(persisted.edges[0]).toMatchObject({ from: 'question', port: 'match', to: target.getAttribute('aria-label')?.replace('terminal ', '') });
    await render();
    expect(root.querySelector('[aria-label^="Route "]')).toBeDefined();
  }));
