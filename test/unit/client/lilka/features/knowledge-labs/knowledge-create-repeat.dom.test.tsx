import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('accepts only one immediate submit and allows retry after a failed request without losing the name', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { KnowledgeLabCreateDialog } = require('@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabCreateDialog');
  let reject!: (error: Error) => void;
  const pending = new Promise<void>((_resolve, fail) => {
    reject = fail;
  });
  const submit = mock(() => pending);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<KnowledgeLabCreateDialog onClose={() => {}} onCreate={submit} isPending={false} error={null} />));
    const input = container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!.call(input, 'Retained Lab');
      input.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event);
    });
    const button = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Create')!;
    await act(async () => {
      button.click();
      button.click();
    });
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => {
      reject(new Error('Persistence unavailable'));
      await pending.catch(() => {});
    });
    expect(input.value).toBe('Retained Lab');
    await act(async () => {
      button.click();
    });
    expect(submit).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
    container.remove();
  }
});
