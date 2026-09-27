import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const updates: Array<[string, unknown]> = [];
mock.module('@/client/lilka/hooks', () => ({
  useDebouncedAgentUpdate: () => ({
    updateField: (field: string, value: unknown) => updates.push([field, value]),
    status: 'idle',
    error: null,
    lastSavedAt: null,
    flush: () => {},
  }),
}));

it('keeps the system prompt editor for a choice Agent and no longer hosts default responses (moved to the Engine)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { PromptTab } = require('@/client/lilka/features/console/views/AgentsView/tabs/PromptTab');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <PromptTab agent={{ id: 'agent-1', systemPrompt: 'Read tools first', defaultResponses: [], model: { interactionKind: 'choice' } } as never} />,
      ),
    );
    // System prompt editor remains intact and editable.
    const editor = container.querySelector('.lk-agent-prompt-editor') as HTMLTextAreaElement;
    expect(editor.value).toBe('Read tools first');
    expect(container.textContent).toContain('state');

    // The default-responses editing UI is gone from the Prompt tab; the notice
    // now points editors to the Engine.
    expect(container.querySelector('.lk-default-responses')).toBeNull();
    expect(container.querySelector('.lk-default-response')).toBeNull();
    expect(container.textContent?.toLowerCase()).toMatch(/engine/);

    // Editing the system prompt still saves via updateField('systemPrompt').
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, 'Updated prompt');
      editor.dispatchEvent(new browser.Event('input', { bubbles: true }));
      editor.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(updates.some(([field]) => field === 'systemPrompt')).toBe(true);
    expect(updates.every(([field]) => field !== 'defaultResponses')).toBe(true);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
    container.remove();
    updates.length = 0;
  }
});
