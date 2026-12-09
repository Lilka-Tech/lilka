import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { HomeProjectCatalog } from '@/client/lilka/features/home/HomeProjectCatalog';

it('renders catalog projects with workspace links and subproject counts', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);

  await act(async () =>
    root.render(
      <MemoryRouter>
        <HomeProjectCatalog
          projects={[
            { id: 'project-1', name: 'API', path: '/work/api', subprojects: ['services/auth', 'services/billing'] },
            { name: 'External', path: '/work/external', subprojects: [] },
          ]}
        />
      </MemoryRouter>,
    ),
  );

  const links = [...host.querySelectorAll('[data-project-entry]')];
  expect(links).toHaveLength(2);
  expect(links[0]?.getAttribute('href')).toBe('/projects/project-1/work');
  expect(links[0]?.textContent).toContain('API · 2');
  expect(links[0]?.getAttribute('title')).toBe('/work/api');
  expect(links[1]?.getAttribute('href')).toBe('/projects');
  expect(links[1]?.textContent).toBe('External');

  await act(async () => root.unmount());
  await browser.happyDOM.close();
});
