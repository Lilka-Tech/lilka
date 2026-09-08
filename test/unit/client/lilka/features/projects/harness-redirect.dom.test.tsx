import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HarnessRedirect } from '@/client/lilka/features/projects/harness/HarnessRedirect';

it('replaces an invalid descendant wildcard with one absolute project route', async () => {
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
  function Location() {
    return <output>{useLocation().pathname}</output>;
  }
  function Descendants() {
    return (
      <Routes>
        <Route path="resources/sharing" element={<Location />} />
        <Route path="*" element={<HarnessRedirect to="resources/sharing" />} />
      </Routes>
    );
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects/a/harness/invalid/deep']}>
          <Routes>
            <Route path="/projects/:projectId/harness/*" element={<Descendants />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
    expect(container.textContent).toBe('/projects/a/harness/resources/sharing');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
