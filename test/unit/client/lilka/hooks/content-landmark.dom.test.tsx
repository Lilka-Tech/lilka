import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';

it('owns one main landmark and names nested content as sections', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ContentShell title="Projects" breadcrumbs={[]}>
          <ContentShell title="Voice" breadcrumbs={[]}>
            <input aria-label="Language" />
          </ContentShell>
        </ContentShell>,
      ),
    );
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('main')?.getAttribute('aria-label')).toBe('Projects');
    expect(container.querySelector('section[aria-label="Voice"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
