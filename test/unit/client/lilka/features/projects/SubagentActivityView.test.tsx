import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SubagentActivityView } from '@/client/lilka/features/projects/views/SubagentActivityView';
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

function makeSubagent(): SubagentState {
  return {
    id: 's1',
    depth: 1,
    role: 'Researcher',
    text: 'Looking into it',
    status: 'running',
    toolCalls: [{ toolName: 'search', args: { q: 'lilka' }, status: 'done' }],
    dialogue: [{ questionId: 'q1', question: 'Which file?', answer: 'src/main.ts', status: 'answered' }],
  };
}

describe('SubagentActivityView', () => {
  it('renders the text sent to the model, its tool calls, and the parent Q/A round-trip', async () => {
    await act(async () => root.render(<SubagentActivityView subagent={makeSubagent()} />));

    // Text-to-model.
    expect(container.textContent).toContain('Looking into it');

    // Tool call entry (name + serialized args).
    const toolCall = container.querySelector('[data-testid="subagent-tool-call"]');
    expect(toolCall).not.toBeNull();
    expect(toolCall?.textContent).toContain('search');
    expect(toolCall?.textContent).toContain('lilka');

    // ask_parent dialogue round-trip (question + answer).
    const dialogue = container.querySelector('[data-testid="subagent-dialogue"]');
    expect(dialogue).not.toBeNull();
    expect(container.textContent).toContain('Which file?');
    expect(container.textContent).toContain('src/main.ts');
  });

  it('shows an empty state when there is no live subagent', async () => {
    await act(async () => root.render(<SubagentActivityView subagent={undefined} />));
    expect(container.querySelector('[data-testid="subagent-content"]')).toBeNull();
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });
});
