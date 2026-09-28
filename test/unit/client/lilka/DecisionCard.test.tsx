import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { t as uiText } from '@/client/lilka/i18n';
import type { DecisionGraphDecisionNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

function mountWindow() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

/** A graph whose entry is a decision with one choice question offering authorized_tools,
 * one score question, plus two terminals — enough to route ports and validate flow. */
function decisionGraph(assembly?: DecisionGraphDecisionNode['assembly']): DecisionGraphV1 {
  return {
    version: 1,
    revision: 0,
    entryNodeId: 'decide',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'decide',
        kind: 'decision',
        enabled: true,
        order: 0,
        questions: [
          { id: 'which_tool', kind: 'choice', prompt: 'Which tool?', options: [{ id: 'a', description: 'A' }], sources: ['authorized_tools'] },
          {
            id: 'risk',
            kind: 'score',
            prompt: 'Risk?',
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 1 },
            ],
            ranges: [{ id: 'low', minimum: 0, maximum: 1 }],
          },
        ],
        assembly,
      },
      { id: 'done', kind: 'terminal', result: 'completed' },
      { id: 'stop', kind: 'terminal', result: 'blocked' },
    ],
    edges: [],
    defaultResponses: [],
  };
}

/** A tiny controlled harness: creates the mount point and captures the latest graph. */
function renderEditor(initial: DecisionGraphV1) {
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  const state = { graph: initial };
  return { root, app, state };
}

it('edits a decision question prompt through the DecisionCard', async () => {
  const browser = mountWindow();
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  const { root, app, state } = renderEditor(decisionGraph());
  const rerender = async () =>
    act(async () =>
      app.render(
        <DecisionGraphEditor
          graph={state.graph}
          availableTools={['fs.read']}
          onChange={(next) => {
            state.graph = next;
          }}
        />,
      ),
    );
  try {
    await rerender();
    // Select the decision node in the flow so its card renders below.
    await act(async () => root.querySelector<HTMLButtonElement>('[aria-label="decision decide"]')!.click());
    const prompt = root.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${uiText('decisionFlow.decisionQuestionPrompt')}"]`)!;
    expect(prompt).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set?.call(prompt, 'Which tool fits best?');
      prompt.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    expect((state.graph.nodes[0] as DecisionGraphDecisionNode).questions[0].prompt).toBe('Which tool fits best?');
    // Adding a question keeps the graph schema-valid (min 1, max 16).
    await act(async () => [...root.querySelectorAll('button')].find((button) => button.textContent === uiText('decisionFlow.decisionAddQuestion'))!.click());
    expect((state.graph.nodes[0] as DecisionGraphDecisionNode).questions).toHaveLength(3);
    expect(DecisionGraphV1Schema.safeParse(state.graph).success).toBe(true);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('builds a tool plan with a multi-source argument and a precedence route', async () => {
  const browser = mountWindow();
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  const { root, app, state } = renderEditor(decisionGraph());
  const rerender = async () =>
    act(async () =>
      app.render(
        <DecisionGraphEditor
          graph={state.graph}
          availableTools={['fs.read']}
          onChange={(next) => {
            state.graph = next;
          }}
        />,
      ),
    );
  const clickByText = async (text: string) => act(async () => [...root.querySelectorAll('button')].find((button) => button.textContent === text)!.click());
  try {
    await rerender();
    await act(async () => root.querySelector<HTMLButtonElement>('[aria-label="decision decide"]')!.click());

    // Add a tool plan, then an argument, then set the arg source to "from a score answer".
    await clickByText(uiText('decisionFlow.decisionAddPlan'));
    await rerender();
    await clickByText(uiText('decisionFlow.decisionAddArg'));
    await rerender();
    const decisionNode = () => state.graph.nodes[0] as DecisionGraphDecisionNode;
    const argName = Object.keys(decisionNode().assembly?.toolPlans?.[0]?.arguments ?? {})[0];
    const argSelect = root.querySelector<HTMLSelectElement>(`select[aria-label="${uiText('decisionFlow.decisionArgSource', { name: argName })}"]`)!;
    expect(argSelect).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLSelectElement.prototype, 'value')?.set?.call(argSelect, 'fromQuestionScore');
      argSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await rerender();
    // The arg now sources from the score question (multi-source assembly).
    const argSource = decisionNode().assembly?.toolPlans?.[0]?.arguments[argName];
    expect(argSource).toEqual({ kind: 'fromQuestionScore', questionId: 'risk' });

    // Add a precedence route; its default condition references a real question.
    await clickByText(uiText('decisionFlow.decisionAddRoute'));
    await rerender();
    const routes = decisionNode().assembly?.routes ?? [];
    expect(routes).toHaveLength(1);
    expect(routes[0].when.length).toBeGreaterThanOrEqual(1);
    // The whole assembled graph stays schema-valid.
    expect(DecisionGraphV1Schema.safeParse(state.graph).success).toBe(true);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('reflects the decision route/plan ports in the orphan-and-unreachable flow validation', async () => {
  const browser = mountWindow();
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  // A decision WITH an assembly (one route + one plan) but NO edges — every derived port
  // (route:auto, plan:call:success/:error, error, abstain) is an orphan, and both
  // terminals are unreachable from the entry.
  const graph = decisionGraph({
    toolPlans: [{ id: 'call', toolRef: { kind: 'fixed', toolId: 'fs.read' }, arguments: {} }],
    routes: [{ id: 'auto', when: [{ questionId: 'which_tool', kind: 'choiceIs', optionId: 'a' }], to: 'auto' }],
  });
  const { root, app, state } = renderEditor(graph);
  try {
    await act(async () =>
      app.render(
        <DecisionGraphEditor
          graph={state.graph}
          onChange={(next) => {
            state.graph = next;
          }}
        />,
      ),
    );
    // The flow problems banner reports orphan answers and unreachable steps (both terminals).
    const problems = root.querySelector('[aria-label="Flow problems"]')!;
    expect(problems).not.toBeNull();
    expect(problems.getAttribute('data-clean')).toBeNull();
    // route:auto is a derived decision port with no destination → shows as an orphan.
    await act(async () => root.querySelector<HTMLButtonElement>('[aria-label="decision decide"]')!.click());
    const answers = root.querySelector('[aria-label="Output variations for decide"]')!;
    expect(answers).not.toBeNull();
    expect(answers.textContent).toContain(uiText('decisionFlow.decisionRouteLabel', { id: 'auto' }));
    expect(answers.textContent).toContain(uiText('decisionFlow.decisionPlanSuccess', { id: 'call' }));
    // At least one orphan warning is visible for the unrouted decision ports.
    expect(answers.querySelectorAll('[data-orphan]').length).toBeGreaterThan(0);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('renders a decision read-only in preview mode with its questions and assembly', async () => {
  const browser = mountWindow();
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  const graph = decisionGraph({
    toolPlans: [
      { id: 'call', toolRef: { kind: 'fromQuestion', questionId: 'which_tool' }, arguments: { path: { kind: 'fromQuestionScore', questionId: 'risk' } } },
    ],
    routes: [{ id: 'auto', when: [{ questionId: 'risk', kind: 'scoreAtLeast', level: 0.5 }], to: 'auto' }],
  });
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  try {
    await act(async () => app.render(<DecisionGraphEditor graph={graph} onChange={() => undefined} preview />));
    // Preview shows read-only cards for every node (no toolbar, no editable prompt).
    expect(root.querySelector('[aria-label="Add decision step"]')).toBeNull();
    expect(root.querySelector(`textarea[aria-label="${uiText('decisionFlow.decisionQuestionPrompt')}"]`)).toBeNull();
    // The decision's read-only body lists its questions and the assembled plan/route.
    const card = root.querySelector('article.lk-decision-card[data-kind="decision"]')!;
    expect(card).not.toBeNull();
    expect(card.textContent).toContain('which_tool');
    expect(card.textContent).toContain(uiText('decisionFlow.decisionPlanFromQuestion', { id: 'which_tool' }));
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});
