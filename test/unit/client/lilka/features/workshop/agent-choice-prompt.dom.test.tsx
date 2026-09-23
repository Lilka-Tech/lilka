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

it('keeps the system prompt editor and saves a selectable default response for a choice Agent', async () => {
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
    expect((container.querySelector('.lk-agent-prompt-editor') as HTMLTextAreaElement).value).toBe('Read tools first');
    expect(container.textContent).toContain('state');
    const label = container.querySelector('input') as HTMLInputElement;
    const response = container.querySelectorAll('textarea')[1] as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!.call(label, 'Sem acesso');
      label.dispatchEvent(new browser.Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')!.set!.call(response, 'Não tenho acesso ao arquivo.');
      response.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    await act(async () =>
      (
        Array.from(container.querySelectorAll('button')).find(
          (button) => button.textContent?.includes('response') || button.textContent?.includes('resposta'),
        ) as HTMLButtonElement
      ).click(),
    );
    expect(updates.at(-1)?.[0]).toBe('defaultResponses');
    expect(updates.at(-1)?.[1]).toMatchObject([{ label: 'Sem acesso', text: 'Não tenho acesso ao arquivo.' }]);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
    container.remove();
    updates.length = 0;
  }
});
