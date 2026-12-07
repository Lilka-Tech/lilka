import { afterEach, beforeEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { KnowledgeDerivedActions } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeDerivedActions';

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Node: browser.Node,
    HTMLElement: browser.HTMLElement,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const button = (label: string) => Array.from(container.querySelectorAll('button')).find((item) => item.textContent === label)!;
it('retains edit data on failure, permits retry, and returns focus after success', async () => {
  let attempts = 0;
  const calls: unknown[] = [];
  await act(async () =>
    root.render(
      <KnowledgeDerivedActions
        kind="nota"
        title="Original"
        content="Authored body"
        onUpdate={async (changes) => {
          calls.push(changes);
          if (++attempts === 1) throw new Error('Offline fixture');
        }}
        onDelete={async () => {
          throw Error('unexpected');
        }}
      />,
    ),
  );
  await act(async () => button('Edit').click());
  const form = container.querySelector('form')!;
  await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe('Offline fixture');
  expect(container.querySelector('textarea')?.value).toBe('Authored body');
  await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(calls).toEqual([
    { title: 'Original', content: 'Authored body' },
    { title: 'Original', content: 'Authored body' },
  ]);
  expect(container.querySelector('form')).toBeNull();
  expect(document.activeElement).toBe(button('Edit'));
});
it('requires confirmation, preserves the record on cancel/error, and prevents repeated deletion while pending', async () => {
  let calls = 0;
  let finish: () => void = () => {};
  await act(async () =>
    root.render(
      <KnowledgeDerivedActions
        kind="artefato"
        title="Report"
        content="Body"
        onUpdate={async () => {}}
        onDelete={async () => {
          if (++calls === 1) throw new Error('Delete fixture failed');
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
        }}
      />,
    ),
  );
  await act(async () => button('Delete').click());
  expect(container.textContent).toContain('Previously ingested sources and their versions will be preserved');
  await act(async () => button('Cancel').click());
  expect(calls).toBe(0);
  await act(async () => button('Delete').click());
  const confirm = () => container.querySelector('dialog')!.querySelectorAll('button');
  const deleteButton = () => Array.from(confirm()).find((item) => item.textContent === 'Delete')!;
  await act(async () => deleteButton().click());
  expect(container.textContent).toContain('Delete fixture failed');
  await act(async () => deleteButton().click());
  expect(calls).toBe(2);
  const deletingButton = () => [...container.querySelectorAll('button')].find((item) => item.textContent?.startsWith('Deleting'))!;
  expect(deletingButton().disabled).toBe(true);
  await act(async () => deletingButton().click());
  expect(calls).toBe(2);
  await act(async () => finish());
  expect(container.querySelector<HTMLDialogElement>('dialog')?.open ?? false).toBe(false);
});
