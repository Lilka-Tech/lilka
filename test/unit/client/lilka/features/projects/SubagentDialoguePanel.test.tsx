import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SubagentDialoguePanel } from '@/client/lilka/features/projects/views/SubagentDialoguePanel';
import type { SubagentState } from '@/client/lilka/types';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function makeSubagents(): Map<string, SubagentState> {
  return new Map<string, SubagentState>([
    [
      's1',
      {
        id: 's1',
        depth: 1,
        role: 'Researcher',
        text: 'Looking into it',
        status: 'running',
        toolCalls: [{ toolName: 'search', args: { q: 'lilka' }, status: 'done' }],
        dialogue: [{ questionId: 'q1', question: 'Which file?', answer: 'src/main.ts', status: 'answered' }],
      },
    ],
    [
      's2',
      {
        id: 's2',
        depth: 1,
        role: 'Writer',
        text: '',
        status: 'done',
        toolCalls: [],
        dialogue: [],
      },
    ],
  ]);
}

describe('SubagentDialoguePanel', () => {
  it('renders one tab per subagent, a disabled composer, no close button, and Q/A pairs', async () => {
    await act(async () => root.render(<SubagentDialoguePanel subagents={makeSubagents()} visible />));

    const tabs = container.querySelectorAll('[role="tab"]');
    expect(tabs).toHaveLength(2);
    expect([...tabs].map((tab) => tab.getAttribute('title'))).toEqual(['Researcher', 'Writer']);

    // Composer is present but visibly disabled — never an editable input.
    const composer = container.querySelector('[aria-disabled]');
    expect(composer).not.toBeNull();
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('textarea')).toBeNull();

    // Tabs are not user-closable: no close button rendered inside the tabs.
    for (const tab of tabs) {
      expect(tab.querySelector('button')).toBeNull();
    }

    // The active (first) subagent renders its Q/A round-trip and tool call.
    expect(container.querySelector('[data-testid="subagent-dialogue"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="subagent-tool-call"]')).not.toBeNull();
    expect(container.textContent).toContain('Which file?');
    expect(container.textContent).toContain('src/main.ts');
  });

  it('shows an empty state when there are no subagents', async () => {
    await act(async () => root.render(<SubagentDialoguePanel subagents={new Map()} visible />));
    expect(container.querySelector('[role="tab"]')).toBeNull();
    expect(container.querySelector('[aria-disabled]')).toBeNull();
    expect(container.textContent).toContain('No active subagents');
  });
});
