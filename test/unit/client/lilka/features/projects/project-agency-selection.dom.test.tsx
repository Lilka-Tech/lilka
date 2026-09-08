import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { useProjectAgencySelection } from '@/client/lilka/features/projects/hooks/useProjectAgencySelection';

it('follows notification URLs and history with a stable agency list, preserves task parameters, and rejects foreign selections', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    sessionStorage: browser.sessionStorage,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const rootElement = document.createElement('div');
  const root = createRoot(rootElement);
  let navigate: ReturnType<typeof useNavigate>;
  let select: (id: string) => void;
  const ids = ['agency-a', 'agency-b'];
  function Probe() {
    const selection = useProjectAgencySelection('project-a', ids);
    navigate = useNavigate();
    select = selection.selectAgency;
    return (
      <output>
        {selection.activeAgencyId ?? 'none'}|{useLocation().search}
      </output>
    );
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/work?view=agencies&agency=agency-a']}>
          <Probe />
        </MemoryRouter>,
      ),
    );
    expect(rootElement.textContent).toStartWith('agency-a|');
    await act(async () => navigate!('/work?view=agencies&agency=agency-b&task=task-b'));
    expect(rootElement.textContent).toBe('agency-b|?view=agencies&agency=agency-b&task=task-b');
    await act(async () => navigate!(-1));
    expect(rootElement.textContent).toBe('agency-a|?view=agencies&agency=agency-a');
    await act(async () => navigate!(1));
    expect(rootElement.textContent).toContain('agency-b&task=task-b');
    await act(async () => select!('agency-a'));
    expect(rootElement.textContent).toBe('agency-a|?view=agencies&agency=agency-a');
    await act(async () => navigate!('/work?view=agencies&agency=foreign&task=foreign-task'));
    expect(rootElement.textContent).toBe('none|?view=agencies&agency=foreign&task=foreign-task');
    expect(sessionStorage.getItem('lilka:project:project-a:activeAgency')).toBe('agency-a');
    expect(sessionStorage.getItem('lilka:project:project-b:activeAgency')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
