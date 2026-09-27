import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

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
    expect(graph().edges[0]).toMatchObject({
      from: first.id,
      port: 'match',
      to: second.id,
      priority: 0,
      enabled: true,
    });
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
    expect(graph().edges[0]).toMatchObject({
      from: first.id,
      port: 'authorized_tools',
      to: second.id,
    });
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
    expect(graph().edges[0]).toMatchObject({
      from: choice.id,
      port: 'selected',
      to: tool.id,
    });
  }));

it('offers authorized Tool IDs and warns when a fixed Tool is unavailable (CSOL-22/24)', async () =>
  renderEditor(
    async ({ graph, click, input, root }) => {
      await click('Add Run Tool');
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Tool tool.id is unavailable in this Agent');
      expect([...root.querySelectorAll('datalist option')].map((option) => option.getAttribute('value'))).toEqual(['safe_search']);
      await input('Tool ID', 'safe_search');
      expect(graph().nodes[0]).toMatchObject({
        kind: 'tool',
        toolId: 'safe_search',
      });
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
    // Phase 3: no templates menu and no drag-connect handles in read-only preview.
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

// --- Phase 3: visual grouping, drag-connect, and one-click templates ---

/** Opens the Templates menu and clicks the item whose visible name starts with `name`. */
async function applyTemplate(root: HTMLDivElement, name: string) {
  const summary = [...root.querySelectorAll('summary')].find((element) => element.textContent?.trim() === 'Templates');
  expect(summary).toBeDefined();
  await act(async () => {
    (summary as HTMLElement).closest('details')?.setAttribute('open', '');
  });
  const item = [...root.querySelectorAll('[role="menuitem"]')].find((element) => element.querySelector('strong')?.textContent?.startsWith(name)) as
    | HTMLButtonElement
    | undefined;
  expect(item).toBeDefined();
  await act(async () => item?.click());
}

it("applies the 'Run Tool -> use one item' template, inserting the expected nodes and edges (Phase 3)", async () =>
  renderEditor(async ({ graph, root }) => {
    await applyTemplate(root, 'Run Tool');
    const kinds = graph().nodes.map((node) => node.kind);
    // Tool + Choice(prior_result_items) + two terminals (deliver item / blocked).
    expect(kinds).toEqual(['tool', 'choice', 'terminal', 'terminal']);
    const choice = graph().nodes.find((node) => node.kind === 'choice');
    expect(choice).toMatchObject({ sources: ['prior_result_items'] });
    const deliver = graph().nodes.find((node) => node.kind === 'terminal' && node.result === 'completed');
    expect(deliver).toMatchObject({ selectedCandidate: 'prior_result_item' });
    // The tool success routes into the item-pick choice; the choice delivers the item.
    const [tool] = graph().nodes;
    expect(graph().edges.some((edge) => edge.from === tool.id && edge.port === 'success')).toBe(true);
    expect(graph().edges.some((edge) => edge.from === choice?.id && edge.port === 'prior_result_items')).toBe(true);
    // The first inserted node becomes the entry when the graph was empty.
    expect(graph().entryNodeId).toBe(tool.id);
    // No orphan warnings after applying the template (Phase 2 validation stays green).
    expect(root.querySelector('.lk-decision-flow__badge--orphan')).toBeNull();
  }));

it("applies the 'Ask Yes / No -> branch' template with fully routed ports (Phase 3)", async () =>
  renderEditor(async ({ graph, root }) => {
    await applyTemplate(root, 'Ask Yes / No');
    expect(graph().nodes.map((node) => node.kind)).toEqual(['noul', 'terminal', 'terminal']);
    const ask = graph().nodes[0];
    const ports = graph()
      .edges.filter((edge) => edge.from === ask.id)
      .map((edge) => edge.port)
      .sort();
    expect(ports).toEqual(['abstain', 'error', 'match', 'nonmatch']);
    expect(root.querySelector('.lk-decision-flow__badge--orphan')).toBeNull();
  }));

it('drag-connecting from a node output dot onto a target routes an answer via onConnect (Phase 3)', async () =>
  renderEditor(async ({ graph, click, root }) => {
    await click('Add Yes / No');
    await click('Add End');
    const [first, second] = graph().nodes;
    const sourceNode = [...root.querySelectorAll('button.lk-decision-flow__node')].find(
      (element) => element.getAttribute('aria-label') === `noul ${first.id}`,
    ) as HTMLElement;
    const handle = sourceNode.querySelector('.lk-decision-flow__dot--handle') as HTMLElement;
    expect(handle).toBeDefined();
    const targetNode = [...root.querySelectorAll('button.lk-decision-flow__node')].find(
      (element) => element.getAttribute('aria-label') === `terminal ${second.id}`,
    ) as HTMLElement;
    const browser = globalThis.window as unknown as Window;
    await act(async () => {
      handle.dispatchEvent(new browser.MouseEvent('pointerdown', { bubbles: true }));
      targetNode.dispatchEvent(new browser.MouseEvent('pointerup', { bubbles: true }));
    });
    // The gesture reused routeAnswer, so a real edge appears from the source's first free port.
    expect(graph().edges).toHaveLength(1);
    expect(graph().edges[0]).toMatchObject({
      from: first.id,
      to: second.id,
      port: 'match',
      enabled: true,
    });
  }));

it('lays out nodes that share a groupId in a group lane and shows the visual-only hint (Phase 3)', async () => {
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
      {
        id: 'e1',
        from: 'a',
        port: 'match',
        to: 'done',
        priority: 0,
        enabled: true,
      },
      {
        id: 'e2',
        from: 'a',
        port: 'nonmatch',
        to: 'done',
        priority: 1,
        enabled: true,
      },
      {
        id: 'e3',
        from: 'a',
        port: 'error',
        to: 'done',
        priority: 2,
        enabled: true,
      },
      {
        id: 'e4',
        from: 'a',
        port: 'abstain',
        to: 'done',
        priority: 3,
        enabled: true,
      },
      {
        id: 'e5',
        from: 'b',
        port: 'match',
        to: 'done',
        priority: 4,
        enabled: true,
      },
      {
        id: 'e6',
        from: 'b',
        port: 'nonmatch',
        to: 'done',
        priority: 5,
        enabled: true,
      },
      {
        id: 'e7',
        from: 'b',
        port: 'error',
        to: 'done',
        priority: 6,
        enabled: true,
      },
      {
        id: 'e8',
        from: 'b',
        port: 'abstain',
        to: 'done',
        priority: 7,
        enabled: true,
      },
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

// --- Phase 5: real single-call group node ---

it('adds a group node, edits mixed-type members, and wires a composite memberId:port route (Phase 5)', async () =>
  renderEditor(async ({ graph, click, input, root, selectNode }) => {
    await click('Add Group (several questions in one call)');
    // The group starts with one noul member and becomes the entry.
    const group = graph().nodes[0];
    expect(group.kind).toBe('group');
    expect(graph().entryNodeId).toBe(group.id);
    expect(group.kind === 'group' && group.members).toHaveLength(1);
    // Add an End node to route a member's answer into.
    await click('Add End');
    const end = graph().nodes[1];
    await selectNode('group', group.id);
    // Add a second member and switch it to a Choice (mixed types in one group).
    await click('Add question to group');
    const kindSelects = [...root.querySelectorAll('[aria-label="Member type"]')] as HTMLSelectElement[];
    expect(kindSelects).toHaveLength(2);
    await act(async () => {
      const target = kindSelects[1]!;
      target.value = 'choice';
      target.dispatchEvent(new (globalThis.window as unknown as Window).Event('change', { bubbles: true }));
    });
    const members = () => {
      const node = graph().nodes.find((item) => item.id === group.id);
      return node && node.kind === 'group' ? node.members : [];
    };
    expect(members().map((member) => member.kind)).toEqual(['noul', 'choice']);
    // The first member (noul, id q1) exposes a composite answer port `q1:match`; wire it to End.
    await input(`Destination for answer "q1:match" of ${group.id}`, end.id);
    const edge = graph().edges.find((item) => item.from === group.id && item.port === 'q1:match');
    expect(edge).toMatchObject({ from: group.id, port: 'q1:match', to: end.id });
    // The mandatory "one call" microcopy is present in the group editor.
    const hint = findByAria(root, 'All questions in this group go to the model in ONE call. Each member routes on its own answer.');
    expect(hint).not.toBeNull();
    expect(hint?.textContent).toContain('ONE call');
  }));
