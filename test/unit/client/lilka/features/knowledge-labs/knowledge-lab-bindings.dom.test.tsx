import { afterEach, beforeEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { KnowledgeLabBindings } from '@/client/lilka/features/console/views/AgentsView/tabs/KnowledgeLabBindings';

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
it('keeps an archived binding visible and removable while hiding unbound archived labs', async () => {
  const selected: string[][] = [];
  await act(async () =>
    root.render(
      <KnowledgeLabBindings
        projectId="a"
        labs={[
          { id: 'bound', name: 'Bound archive', status: 'archived', sourceCount: 2 },
          { id: 'hidden', name: 'Unbound archive', status: 'archived', sourceCount: 1 },
          { id: 'active', name: 'Active', status: 'active', sourceCount: 1 },
        ]}
        selectedIds={['bound']}
        loading={false}
        failed={false}
        retry={() => {}}
        onChange={(ids) => selected.push(ids)}
      />,
    ),
  );
  // Each lab now renders as a Toggle switch (button role="switch"), matching the context-injection card.
  const switches = container.querySelectorAll('[role="switch"]');
  expect(switches).toHaveLength(2);
  expect(switches[0].getAttribute('aria-checked')).toBe('true');
  expect(container.textContent).toContain('Archived (no retrieval)');
  expect(container.textContent).not.toContain('Unbound archive');
  await act(async () => (switches[0] as HTMLButtonElement).click());
  expect(selected).toEqual([[]]);
});
it('exposes a retry after load failure instead of reporting an empty catalog', async () => {
  let retried = 0;
  await act(async () =>
    root.render(<KnowledgeLabBindings projectId="a" labs={[]} selectedIds={[]} loading={false} failed retry={() => retried++} onChange={() => {}} />),
  );
  expect(container.textContent).toContain('Could not load');
  expect(container.textContent).not.toContain('Nenhum Knowledge Lab');
  await act(async () => container.querySelector('button')!.click());
  expect(retried).toBe(1);
});
