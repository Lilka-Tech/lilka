import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

// Decision Card v2 (Phase G) — the authoring model is a SINGLE `decision` (the step) plus one
// or more `terminal` end states. The toolbar exposes only "Add Decision" (disabled once one
// exists) and "Add End". Question types (choice/noul/score) are edited INSIDE the DecisionCard
// (covered by DecisionCard.test.tsx), never as standalone top-level nodes.

const blank = (): DecisionGraphV1 => ({
  version: 1,
  revision: 0,
  entryNodeId: null,
  maxSteps: 16,
  maxProviderCalls: 16,
  nodes: [],
  edges: [],
});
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
    crypto: globalThis.crypto,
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

it('adds a Decision and an End, sets the Decision as entry, and disables Add Decision once one exists', async () =>
  renderEditor(async ({ graph, click, root }) => {
    await click('Add Decision (N questions in one call)');
    await click('Add End'); // the terminal add button label is the "terminal" kind badge
    expect(graph().nodes.map((node) => node.kind)).toEqual(['decision', 'terminal']);
    expect(graph().entryNodeId).toBe(graph().nodes[0]?.id);
    // The model holds exactly one decision, so "Add Decision" is disabled after the first.
    const addDecision = [...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Add Decision (N questions in one call)') as
      | HTMLButtonElement
      | undefined;
    expect(addDecision?.disabled).toBe(true);
  }));

it('routes a decision answer to a terminal inline and reflects it as an edge (CSOL-09)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Decision (N questions in one call)');
    await click('Add End');
    const [decision, end] = graph().nodes;
    await selectNode('decision', decision.id);
    // The default decision has a single noul question `q1`; route its "q1:match" answer to the terminal.
    await input(`Destination for answer "q1:match" of ${decision.id}`, end.id);
    const edge = graph().edges.find((item) => item.from === decision.id && item.port === 'q1:match');
    expect(edge).toMatchObject({ from: decision.id, port: 'q1:match', to: end.id, enabled: true });
  }));

it('removes a route by clearing the destination without altering the steps (CSOL-03/09)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Decision (N questions in one call)');
    await click('Add End');
    const [decision, end] = graph().nodes;
    await selectNode('decision', decision.id);
    await input(`Destination for answer "q1:match" of ${decision.id}`, end.id);
    expect(graph().edges).toHaveLength(1);
    await input(`Destination for answer "q1:match" of ${decision.id}`, '');
    expect(graph().edges).toEqual([]);
    expect(graph().nodes).toHaveLength(2);
  }));

it('redirects and disables a route without deleting it (CSOL-09/18)', async () =>
  renderEditor(async ({ graph, click, input, root, selectNode }) => {
    await click('Add Decision (N questions in one call)');
    await click('Add End');
    await click('Add End');
    const [decision, first, second] = graph().nodes;
    await selectNode('decision', decision.id);
    await input(`Destination for answer "q1:match" of ${decision.id}`, first.id);
    await input(`Destination for answer "q1:match" of ${decision.id}`, second.id);
    expect(graph().edges[0].to).toBe(second.id);
    const checkbox = findByAria(root, `Enable route for answer "q1:match" of ${decision.id}`) as HTMLInputElement;
    await act(async () => checkbox.click());
    expect(graph().edges[0]).toMatchObject({ enabled: false, to: second.id });
  }));

it('deletes a step and its connections (CSOL-03/09)', async () =>
  renderEditor(async ({ graph, click, input, selectNode }) => {
    await click('Add Decision (N questions in one call)');
    await click('Add End');
    const [decision, end] = graph().nodes;
    await selectNode('decision', decision.id);
    await input(`Destination for answer "q1:match" of ${decision.id}`, end.id);
    // "Delete step" on the selected decision removes that node and the edge it owned.
    await click('Delete step');
    expect(graph().nodes.map((node) => node.id)).toEqual([end.id]);
    expect(graph().edges).toEqual([]);
  }));

it('drag-connecting from a decision output dot onto a target routes an answer via onConnect (Phase 3)', async () =>
  renderEditor(async ({ graph, click, root }) => {
    await click('Add Decision (N questions in one call)');
    await click('Add End');
    const [decision, end] = graph().nodes;
    const sourceNode = [...root.querySelectorAll('button.lk-decision-flow__node')].find(
      (element) => element.getAttribute('aria-label') === `decision ${decision.id}`,
    ) as HTMLElement;
    const handle = sourceNode.querySelector('.lk-decision-flow__dot--handle') as HTMLElement;
    expect(handle).toBeDefined();
    const targetNode = [...root.querySelectorAll('button.lk-decision-flow__node')].find(
      (element) => element.getAttribute('aria-label') === `terminal ${end.id}`,
    ) as HTMLElement;
    const browser = globalThis.window as unknown as Window;
    await act(async () => {
      handle.dispatchEvent(new browser.MouseEvent('pointerdown', { bubbles: true }));
      targetNode.dispatchEvent(new browser.MouseEvent('pointerup', { bubbles: true }));
    });
    // The gesture reused routeAnswer, so a real edge appears from the decision's first free port.
    expect(graph().edges).toHaveLength(1);
    expect(graph().edges[0]).toMatchObject({ from: decision.id, to: end.id, enabled: true });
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
      {
        id: 'pick',
        kind: 'choice',
        prompt: 'Which path?',
        enabled: true,
        order: 0,
        options: [{ id: 'accept', description: 'Accept it' }],
        sources: [],
      },
      {
        id: 'confident',
        kind: 'noul',
        prompt: 'Sure?',
        enabled: true,
        order: 1,
        threshold: 0.7,
      },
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
    edges: [
      {
        id: 'e1',
        from: 'pick',
        port: 'accept',
        to: 'done',
        priority: 0,
        enabled: true,
      },
    ],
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
    // Phase G: no templates menu and no drag-connect handles in read-only preview.
    expect([...root.querySelectorAll('summary')].some((element) => element.textContent?.trim() === 'Templates')).toBe(false);
    expect(root.querySelector('.lk-decision-flow__dot--handle')).toBeNull();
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

it('lays out nodes that share a groupId in a group lane and shows the visual-only hint (legacy graphs)', async () => {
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
    entryNodeId: 'a',
    maxSteps: 16,
    maxProviderCalls: 16,
    nodes: [
      {
        id: 'a',
        kind: 'noul',
        prompt: 'One?',
        enabled: true,
        order: 0,
        threshold: 0.8,
        groupId: 'triage',
        groupOrder: 1,
      },
      {
        id: 'b',
        kind: 'noul',
        prompt: 'Two?',
        enabled: true,
        order: 1,
        threshold: 0.8,
        groupId: 'triage',
        groupOrder: 0,
      },
      { id: 'done', kind: 'terminal', result: 'completed' },
    ],
    edges: [
      { id: 'e1', from: 'a', port: 'match', to: 'done', priority: 0, enabled: true },
      { id: 'e2', from: 'a', port: 'nonmatch', to: 'done', priority: 1, enabled: true },
      { id: 'e3', from: 'a', port: 'error', to: 'done', priority: 2, enabled: true },
      { id: 'e4', from: 'a', port: 'abstain', to: 'done', priority: 3, enabled: true },
      { id: 'e5', from: 'b', port: 'match', to: 'done', priority: 4, enabled: true },
      { id: 'e6', from: 'b', port: 'nonmatch', to: 'done', priority: 5, enabled: true },
      { id: 'e7', from: 'b', port: 'error', to: 'done', priority: 6, enabled: true },
      { id: 'e8', from: 'b', port: 'abstain', to: 'done', priority: 7, enabled: true },
    ],
    defaultResponses: [],
  };
  const root = document.createElement('div');
  document.body.append(root);
  const reactRoot = createRoot(root);
  try {
    await act(async () => reactRoot.render(<DecisionGraphEditor graph={graph} onChange={() => undefined} />));
    // A single group lane wraps both grouped nodes.
    const lane = root.querySelector('.lk-decision-flow__group');
    expect(lane).not.toBeNull();
    expect(lane?.getAttribute('data-group-id')).toBe('triage');
    // The mandatory "grouping is only visual" microcopy is present.
    const hint = findByAria(root, uiHint());
    expect(hint).not.toBeNull();
    expect(hint?.textContent).toContain('ONE provider call');
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

/** The exact groupVisualHint copy (kept here to avoid importing the whole catalog). */
function uiHint(): string {
  return 'Grouping is visual only: each step in a group is still ONE provider call (one call per step). A single call for the whole group comes later (real groups).';
}
