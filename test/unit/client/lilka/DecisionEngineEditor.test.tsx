import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { t as uiText } from '@/client/lilka/i18n';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

const engineId = '00000000-0000-4000-8000-000000000099';
const defaultEngineId = '00000000-0000-4000-8000-000000000098';
let saved: Record<string, unknown> | null = null;

function presetWithResponses(responses: Array<{ id: string; label: string; text: string }> = []) {
  return { ...createSystemOneGraphPreset(), defaultResponses: responses };
}

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      decisionEngineRouter: { list: { invalidate: async () => undefined } },
      agentRouter: { queryAgentsByProject: { invalidate: async () => undefined } },
    }),
    decisionEngineRouter: {
      list: {
        useQuery: () => ({
          data: [
            {
              id: engineId,
              name: 'Test Engine',
              description: 'Decide',
              projectId: 'project-1',
              isDefault: false,
              revision: 2,
              graph: presetWithResponses([{ id: '11111111-1111-4111-8111-111111111111', label: 'Greeting', text: 'Hello there.' }]),
            },
            {
              id: defaultEngineId,
              name: 'Engine padrão System 1',
              description: 'Decide a próxima ação',
              projectId: null,
              isDefault: true,
              revision: 1,
              graph: presetWithResponses(),
            },
          ],
        }),
      },
      update: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async (input: Record<string, unknown>) => {
            saved = input;
            return input;
          },
        }),
      },
    },
  },
}));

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

it('edits and saves a reusable System 1 engine rather than editing the Agent', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  saved = null;
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={engineId} projectId="project-1" />));
    expect(root.textContent).toContain(uiText('engineEditor.responsesTitle'));
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).not.toBeNull();
    const nameInput = root.querySelector<HTMLInputElement>(`input[aria-label="${uiText('engineEditor.engineName')}"]`)!;
    expect(nameInput.value).toBe('Test Engine');
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set?.call(nameInput, 'Renamed Engine');
      nameInput.dispatchEvent(new browser.Event('input', { bubbles: true }));
      nameInput.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => [...root.querySelectorAll('button')].find((button) => button.textContent === uiText('engineEditor.save'))!.click());
    expect(saved).toMatchObject({ id: engineId, expectedRevision: 2, name: 'Renamed Engine' });
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('hosts the ready-made responses on the engine and saves them inside the graph', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  saved = null;
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={engineId} projectId="project-1" />));
    // The ready-made responses section is present and shows the existing response.
    const section = root.querySelector(`[aria-label="${uiText('engineEditor.responsesTitle')}"]`);
    expect(section).not.toBeNull();
    const existingLabel = root.querySelector<HTMLInputElement>('input[aria-label^="Label "]')!;
    expect(existingLabel.value).toBe('Greeting');

    // Open the "+" add tile, which reveals the add-response modal.
    await act(async () => root.querySelector<HTMLButtonElement>('button.lk-default-response__tile')!.click());
    const newLabel = root.querySelector<HTMLInputElement>(`input[aria-label="${uiText('engineEditor.responseNewLabel')}"]`)!;
    const newText = root.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${uiText('engineEditor.responseNewText')}"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set?.call(newLabel, 'Blocked');
      newLabel.dispatchEvent(new browser.Event('input', { bubbles: true }));
      newLabel.dispatchEvent(new browser.Event('change', { bubbles: true }));
      Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')?.set?.call(newText, 'No access to that file.');
      newText.dispatchEvent(new browser.Event('input', { bubbles: true }));
      newText.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    // Submit the modal via its add button.
    await act(async () => root.querySelector<HTMLButtonElement>('button.lk-default-response__add')!.click());

    // Save and assert the responses travel inside graph.defaultResponses.
    await act(async () => [...root.querySelectorAll('button')].find((button) => button.textContent === uiText('engineEditor.save'))!.click());
    expect(saved).not.toBeNull();
    const graph = saved!.graph as { defaultResponses: Array<{ label: string; text: string }> };
    expect(graph.defaultResponses).toMatchObject([
      { label: 'Greeting', text: 'Hello there.' },
      { label: 'Blocked', text: 'No access to that file.' },
    ]);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('opens the how-it-works explanation in a floating info modal', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={engineId} projectId="project-1" />));
    // The dense explanation is hidden until the info button opens the modal.
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(root.querySelector(`[aria-label="${uiText('engineEditor.howItWorks')}"]`)).toBeNull();
    const info = root.querySelector<HTMLButtonElement>(`button[aria-label="${uiText('engineEditor.info')}"]`)!;
    expect(info).not.toBeNull();
    await act(async () => info.click());
    // After opening, the explanation is shown inside a floating dialog.
    const dialog = root.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-label')).toBe(uiText('engineEditor.howItWorks'));
    // Closing the modal hides it again.
    await act(async () => root.querySelector<HTMLButtonElement>('.lk-engine-modal__close')!.click());
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('reframes the how-it-works modal around Decision: N questions in one call, assembly, gating and cost', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={engineId} projectId="project-1" />));
    await act(async () => root.querySelector<HTMLButtonElement>(`button[aria-label="${uiText('engineEditor.info')}"]`)!.click());
    const dialog = root.querySelector('[role="dialog"]')!;
    // The reframe replaces the "one question at a time" mental model with the Decision one:
    // N questions in one call, assembly (tool plans + routes), confidence gating and +1 cost.
    expect(dialog.textContent).toContain(uiText('engineEditor.decisionCalloutTitle'));
    expect(dialog.textContent).toContain(uiText('engineEditor.decisionFanOut'));
    expect(dialog.textContent).toContain(uiText('engineEditor.decisionAssembly'));
    expect(dialog.textContent).toContain(uiText('engineEditor.decisionRouting'));
    expect(dialog.textContent).toContain(uiText('engineEditor.decisionCost'));
    // And the old "one question at a time" mental model must no longer appear (spec §4.4).
    expect(dialog.textContent).not.toContain('one question at a time');
    expect(dialog.textContent).not.toContain('uma pergunta por vez');
    expect(dialog.textContent).not.toContain('una pregunta a la vez');
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('adds a Decision node from the toolbar and saves a schema-valid minimal decision', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const { DecisionGraphV1Schema } = await import('@/server/shared/types/decision-graph');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  saved = null;
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={engineId} projectId="project-1" />));
    // The toolbar offers "Add Decision" beside the choice/noul/score/group buttons.
    const addDecision = [...root.querySelectorAll('button')].find((button) => button.textContent === uiText('decisionFlow.addDecision'))!;
    expect(addDecision).not.toBeNull();
    await act(async () => addDecision.click());
    // A decision card is now selected and rendered with its questions section.
    expect(root.textContent).toContain(uiText('decisionFlow.decisionQuestionsHeading'));
    expect(root.textContent).toContain(uiText('decisionFlow.decisionAssemblyHeading'));
    // Save: the persisted graph must contain a valid decision node (min 1 question).
    await act(async () => [...root.querySelectorAll('button')].find((button) => button.textContent === uiText('engineEditor.save'))!.click());
    expect(saved).not.toBeNull();
    const graph = saved!.graph as { nodes: Array<{ kind: string; questions?: unknown[] }> };
    const decision = graph.nodes.find((node) => node.kind === 'decision')!;
    expect(decision).toBeDefined();
    expect(decision.questions).toHaveLength(1);
    // The saved graph round-trips through the schema (the new decision is valid).
    expect(DecisionGraphV1Schema.safeParse(saved!.graph).success).toBe(true);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('wraps the engine editor in a vertically scrollable container so tall content can scroll', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={engineId} projectId="project-1" />));
    const main = root.querySelector<HTMLElement>('main.lk-agent-runtime');
    expect(main).not.toBeNull();
    // The engine editor bypasses ResourceEditorShell, so it must provide its own
    // scroll container: the direct parent of <main> scrolls vertically and fills
    // the (overflow:hidden) workshop pane.
    const scrollParent = main!.parentElement!;
    expect(scrollParent.style.overflowY).toBe('auto');
    expect(scrollParent.style.flexGrow).toBe('1');
    expect(['0', '0px']).toContain(scrollParent.style.minHeight);
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});

it('shows the default System 1 engine graph read-only with per-question variations and no editing controls', async () => {
  const browser = mountWindow();
  const { DecisionEngineEditor } = await import('@/client/lilka/features/workshop/editors/engines/DecisionEngineEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const app = createRoot(root);
  saved = null;
  try {
    await act(async () => app.render(<DecisionEngineEditor engineId={defaultEngineId} projectId="project-1" />));
    // The actual graph is rendered (not just prose): the diagram and read-only details exist.
    expect(root.querySelector('[aria-label="Decision flow diagram"]')).not.toBeNull();
    expect(root.querySelector('[aria-label="Configuration details"]')).not.toBeNull();
    // The entry choice question exposes its output variations mapped to destinations.
    const variations = root.querySelector('[aria-label="Output variations for next_action"]');
    expect(variations).not.toBeNull();
    expect(variations?.textContent).toContain('Authorized tool');
    // Read-only: no add-step toolbar, no save button, no editable connection form.
    expect(root.querySelector('[aria-label="Add decision step"]')).toBeNull();
    expect([...root.querySelectorAll('button')].some((button) => button.textContent === uiText('engineEditor.save'))).toBe(false);
    // Ready-made responses are also shown read-only (no add button).
    expect(root.querySelector(`[aria-label="${uiText('engineEditor.responsesTitle')}"]`)).not.toBeNull();
    expect([...root.querySelectorAll('button')].some((button) => button.textContent === uiText('engineEditor.responseAdd'))).toBe(false);
    expect(saved).toBeNull();
  } finally {
    await act(async () => app.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
});
