import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const blank = (): DecisionGraphV1 => ({ version: 1, revision: 0, entryNodeId: null, maxSteps: 16, maxProviderCalls: 16, nodes: [], edges: [] });
/** Attribute lookup that tolerates aria-labels containing quotes (e.g. answer "Yes"). */
function findByAria(root: ParentNode, label: string): Element | null {
  return [...root.querySelectorAll('[aria-label]')].find((element) => element.getAttribute('aria-label') === label) ?? null;
}
async function renderEditor(
  run: (ui: {
    root: HTMLDivElement;
    graph: () => DecisionGraphV1;
    click: (name: string) => Promise<void>;
    input: (name: string, value: string) => Promise<void>;
    selectNode: (kind: string, id: string) => Promise<void>;
  }) => Promise<void>,
  availableTools?: string[],
) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const reactRoot = createRoot(root);
  let graph = blank();
  const redraw = async () =>
    act(async () =>
      reactRoot.render(
        <DecisionGraphEditor
          graph={graph}
          availableTools={availableTools}
          onChange={(next) => {
            graph = next;
            void redraw();
          }}
        />,
      ),
    );
  const click = async (name: string) => {
    const button = [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === name);
    expect(button).toBeDefined();
    await act(async () => button?.click());
  };
  const input = async (name: string, value: string) => {
    const element = findByAria(root, name) as HTMLInputElement | HTMLSelectElement;
    expect(element).toBeDefined();
    await act(async () => {
      if (element.tagName === 'SELECT') {
        element.value = value;
        element.dispatchEvent(new browser.Event('change', { bubbles: true }));
      } else {
        const prototype = element.tagName === 'TEXTAREA' ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
        element.dispatchEvent(new browser.Event('input', { bubbles: true }));
      }
    });
  };
  const selectNode = async (kind: string, id: string) => {
    const node = [...root.querySelectorAll('button.lk-decision-flow__node')].find((element) => element.getAttribute('aria-label') === `${kind} ${id}`);
    expect(node).toBeDefined();
    await act(async () => (node as HTMLButtonElement).click());
  };
  try {
    await redraw();
    await run({ root, graph: () => graph, click, input, selectNode });
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

it('adds typed questions and sets the first step as entry (CSOL-06/07/08)', async () =>
  renderEditor(async ({ graph, click }) => {
    await click('Add Choice');
    await click('Add Yes / No');
    await click('Add Score');
    expect(graph().nodes.map((node) => node.kind)).toEqual(['choice', 'noul', 'score']);
    expect(graph().entryNodeId).toBe(graph().nodes[0]?.id);
  }));

it('edits a Noul threshold and disables its question (CSOL-07/18)', async () =>
  renderEditor(async ({ graph, click, input, root }) => {
    await click('Add Yes / No');
    await input('True threshold', '0.95');
    expect(graph().nodes[0]).toMatchObject({ kind: 'noul', threshold: 0.95 });
    const checkbox = root.querySelector('[aria-label="Question enabled"]') as HTMLInputElement;
    await act(async () => checkbox.click());
    expect(graph().nodes[0]).toMatchObject({ enabled: false });
  }));

it('routes an answer to a destination inline and reflects it as an edge (CSOL-09)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Yes / No');
    await click('Add End');
    const [first, second] = graph().nodes;
    await selectNode('noul', first.id);
    // The "Yes" answer of the Bool question routes directly to the terminal step.
    await input(`Destination for answer "Yes" of ${first.id}`, second.id);
    expect(graph().edges[0]).toMatchObject({ from: first.id, port: 'match', to: second.id, priority: 0, enabled: true });
  }));

it('deletes a step and its connections (CSOL-03/09)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Yes / No');
    await click('Add End');
    const [first, second] = graph().nodes;
    await selectNode('noul', first.id);
    await input(`Destination for answer "Yes" of ${first.id}`, second.id);
    // "Delete step" on the selected (first) card removes that node and the edge it owned.
    await click('Delete step');
    expect(graph().nodes.map((node) => node.id)).toEqual([second.id]);
    expect(graph().edges).toEqual([]);
  }));

it('edits Choice options and Score ranges as graph data (CSOL-06/08)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Choice');
    await input('Choice options', 'accept: Accept\nreject: Reject');
    expect(graph().nodes[0]).toMatchObject({
      options: [
        { id: 'accept', description: 'Accept' },
        { id: 'reject', description: 'Reject' },
      ],
    });
    await click('Add Score');
    await input('Score ranges', 'low: 0: 0.4\nhigh: 0.5: 1');
    expect(graph().nodes[1]).toMatchObject({
      ranges: [
        { id: 'low', minimum: 0, maximum: 0.4 },
        { id: 'high', minimum: 0.5, maximum: 1 },
      ],
    });
  }));

it('removes a route by clearing the destination without altering the steps (CSOL-03/09)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Yes / No');
    await click('Add End');
    const [first, second] = graph().nodes;
    await selectNode('noul', first.id);
    await input(`Destination for answer "Yes" of ${first.id}`, second.id);
    expect(graph().edges).toHaveLength(1);
    await input(`Destination for answer "Yes" of ${first.id}`, '');
    expect(graph().edges).toEqual([]);
    expect(graph().nodes).toHaveLength(2);
  }));

it('edits dynamic Choice catalogs and routes their answer to a destination (CSOL-06/09)', async () =>
  renderEditor(async ({ graph, click, input, root, selectNode }) => {
    await click('Add Choice');
    const source = root.querySelector('[aria-label="Source authorized_tools"]') as HTMLInputElement;
    await act(async () => source.click());
    expect(graph().nodes[0]).toMatchObject({ sources: ['authorized_tools'] });
    await click('Add End');
    const [first, second] = graph().nodes;
    await selectNode('choice', first.id);
    // The dynamic "authorized tools" answer becomes a routable answer row.
    await input(`Destination for answer "Authorized tool" of ${first.id}`, second.id);
    expect(graph().edges[0]).toMatchObject({ from: first.id, port: 'authorized_tools', to: second.id });
  }));

it('routes the schema_arguments "selected" answer to a Tool step (CSOL-09)', async () =>
  renderEditor(async ({ graph, click, input, root, selectNode }) => {
    await click('Add Choice');
    const source = root.querySelector('[aria-label="Source schema_arguments"]') as HTMLInputElement;
    await act(async () => source.click());
    await click('Add Run Tool');
    const [choice, tool] = graph().nodes;
    await selectNode('choice', choice.id);
    await input(`Destination for answer "Selected" of ${choice.id}`, tool.id);
    expect(graph().edges[0]).toMatchObject({ from: choice.id, port: 'selected', to: tool.id });
  }));

it('offers authorized Tool IDs and warns when a fixed Tool is unavailable (CSOL-22/24)', async () =>
  renderEditor(
    async ({ graph, click, input, root }) => {
      await click('Add Run Tool');
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Tool tool.id is unavailable in this Agent');
      expect([...root.querySelectorAll('datalist option')].map((option) => option.getAttribute('value'))).toEqual(['safe_search']);
      await input('Tool ID', 'safe_search');
      expect(graph().nodes[0]).toMatchObject({ kind: 'tool', toolId: 'safe_search' });
      expect(root.querySelector('[role="alert"]')).toBeNull();
    },
    ['safe_search'],
  ));

it('redirects and disables a route without deleting it (CSOL-09/18)', async () =>
  renderEditor(async ({ graph, click, input, root, selectNode }) => {
    await click('Add Yes / No');
    await click('Add End');
    await click('Add End');
    const [first, second, third] = graph().nodes;
    await selectNode('noul', first.id);
    await input(`Destination for answer "Yes" of ${first.id}`, second.id);
    // Redirect the same answer to the third step.
    await input(`Destination for answer "Yes" of ${first.id}`, third.id);
    expect(graph().edges[0].to).toBe(third.id);
    // Disable the route without removing it.
    const checkbox = findByAria(root, `Enable route for answer "Yes" of ${first.id}`) as HTMLInputElement;
    await act(async () => checkbox.click());
    expect(graph().edges[0]).toMatchObject({ enabled: false, to: third.id });
  }));

it('renders read-only answers and configuration details for choice/score/noul in preview mode', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  const graph: DecisionGraphV1 = {
    version: 1,
    revision: 0,
    entryNodeId: 'pick',
    maxSteps: 16,
    maxProviderCalls: 16,
    nodes: [
      { id: 'pick', kind: 'choice', prompt: 'Which path?', enabled: true, order: 0, options: [{ id: 'accept', description: 'Accept it' }], sources: [] },
      { id: 'confident', kind: 'noul', prompt: 'Sure?', enabled: true, order: 1, threshold: 0.7 },
      {
        id: 'grade',
        kind: 'score',
        prompt: 'How strong?',
        enabled: true,
        order: 2,
        legend: [
          { id: 'low', label: 'Low', value: 0 },
          { id: 'high', label: 'High', value: 1 },
        ],
        ranges: [
          { id: 'lo', minimum: 0, maximum: 0.5 },
          { id: 'hi', minimum: 0.500001, maximum: 1 },
        ],
      },
      { id: 'done', kind: 'terminal', result: 'completed' },
    ],
    edges: [{ id: 'e1', from: 'pick', port: 'accept', to: 'done', priority: 0, enabled: true }],
  };
  const root = document.createElement('div');
  document.body.append(root);
  const reactRoot = createRoot(root);
  try {
    await act(async () => reactRoot.render(<DecisionGraphEditor graph={graph} onChange={() => undefined} preview />));
    // No editing affordances in preview.
    expect(root.querySelector('[aria-label="Add decision step"]')).toBeNull();
    expect(root.querySelector('[aria-label="Connect steps"]')).toBeNull();
    expect([...root.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Delete step')).toBe(false);
    // Each question kind exposes its answers mapped to a destination.
    const choiceVars = root.querySelector('[aria-label="Output variations for pick"]');
    expect(choiceVars?.textContent).toContain('accept');
    expect(choiceVars?.textContent).toContain('End'); // routed to terminal "End · done"
    expect(root.querySelector('[aria-label="Output variations for confident"]')?.textContent).toContain('Yes');
    const scoreVars = root.querySelector('[aria-label="Output variations for grade"]');
    expect(scoreVars?.textContent).toContain('lo');
    expect(scoreVars?.textContent).toContain('hi');
    expect(scoreVars?.textContent).toContain('no next step');
    // Read-only configuration details expose prompts, threshold, legend and ranges.
    const details = root.querySelector('[aria-label="Configuration details"]');
    expect(details?.textContent).toContain('Which path?');
    expect(root.querySelector('[aria-label="Output variations for confident"]')?.textContent).toContain('0.7'); // threshold surfaced in answer detail
    const scoreDetails = [...root.querySelectorAll('[aria-label="Configuration details"]')].map((element) => element.textContent).join(' ');
    expect(scoreDetails).toContain('High = 1');
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});
