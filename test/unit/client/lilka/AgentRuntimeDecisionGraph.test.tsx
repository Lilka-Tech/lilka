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
    agentRouter: {
      queryAgentEffectiveRuntime: { useQuery: () => ({ data: null }) },
      updateAgent: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: { id: string; decisionGraph: DecisionGraphV1 }) => {
            saveCalls.push(input);
            if (rejectSave) throw new Error('Revision conflict');
            persisted = input.decisionGraph;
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
    act(async () => reactRoot.render(<AgentRuntimeSection agent={{ id: 'agent-1', decisionGraph: agentGraph } as never} projectId="project-1" />));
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
    await click('Add terminal');
    expect(root.textContent).toContain('Unsaved changes');
    await click('Save decision flow');
    expect(saveCalls[0]).toMatchObject({ id: 'agent-1', decisionGraph: { revision: 5, nodes: [{ id: 'question' }, { kind: 'terminal' }] } });
    expect(root.textContent).toContain('Saved revision: 5');
    await render();
    expect(root.querySelectorAll('[aria-label^="terminal "]')).toHaveLength(1);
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
    await click('Add terminal');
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
    await click('Add terminal');
    await click('Save decision flow');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Revision conflict');
    expect(root.textContent).toContain('Saved revision: 4');
    expect(root.textContent).toContain('Unsaved changes');
    expect(persisted.nodes).toHaveLength(1);
  }));

it('leaves an Agent without a graph visibly unconfigured (CSOL-05)', async () =>
  mount(async ({ root }) => {
    expect(root.textContent).toContain('Decision flow is not configured for this Agent.');
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).toBeNull();
    expect(saveCalls).toHaveLength(0);
  }, null));

it('connects a canvas output, saves it, and restores its route (CSOL-09/18)', async () =>
  mount(async ({ root, click, render }) => {
    await click('Add terminal');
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
