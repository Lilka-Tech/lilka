import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes, useParams } from 'react-router-dom';
import { useHarnessRoute } from '@/client/lilka/features/projects/harness/HarnessLayout';

for (const route of ['resources/agents', 'resources/knowledge', 'resources/improvements', 'resources/triggers', 'resources/general']) {
  it(`resolves packaged file hash route ${route}`, async () => {
    const browser = new Window({ url: `file:///Applications/Lilka.app/Contents/Resources/app.asar/dist/index.html#/projects/a/harness/${route}` });
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const container = document.createElement('div');
    const root = createRoot(container);
    function Probe() {
      const params = useParams();
      const resolved = useHarnessRoute(params);
      return (
        <output>
          {resolved.activeCategory}/{resolved.activeSection?.id}
        </output>
      );
    }
    try {
      await act(async () =>
        root.render(
          <HashRouter>
            <Routes>
              <Route path="/projects/:projectId/harness/resources/:sectionId" element={<Probe />} />
              <Route path="/projects/:projectId/harness/settings/:sectionId" element={<Probe />} />
            </Routes>
          </HashRouter>,
        ),
      );
      expect(container.textContent).toBe(route);
    } finally {
      await act(async () => root.unmount());
      browser.happyDOM.abort();
    }
  });
}
