import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';

// Lightweight mocks for heavy children so the test focuses on the titlebar's
// own dock toggles. The right dock (codeSidebarHidden) must remain; the left
// "threads" dock (work.showThreads/work.hideThreads/toggleWorkLeftSidebarHidden)
// must be gone after moving the chat list into the right side panel.
let toggleCodeCalls = 0;
mock.module('@/client/lilka/contexts/WorkspaceChromeContext', () => ({
  useWorkspaceChrome: () => ({
    workLeftSidebarHidden: false,
    codeSidebarHidden: false,
    toggleCodeSidebarHidden: () => {
      toggleCodeCalls += 1;
    },
  }),
}));
mock.module('react-router-dom', () => ({
  NavLink: ({ children, ...rest }: { children: ReactNode }) => <a {...rest}>{children}</a>,
  useLocation: () => ({ pathname: '/projects/p1/work', search: '' }),
  useNavigate: () => () => {},
}));
mock.module('@/client/lilka/features/projects/components/ActiveRecordingsMenu', () => ({ RecordingsDropdown: () => <span>recordings</span> }));
mock.module('@/client/lilka/features/projects/components/ProjectSwitcherDropdown', () => ({ ProjectSwitcherDropdown: () => <span>switcher</span> }));
mock.module('@/client/lilka/features/projects/components/ProjectWorktreeSwitcher', () => ({ ProjectWorktreeSwitcher: () => <span>worktree</span> }));
mock.module('@/client/lilka/features/projects/harness/HarnessCategorySwitcher', () => ({ HarnessCategorySwitcher: () => <span>harness</span> }));
mock.module('@/client/lilka/components/atoms/Icon', () => ({ Icon: ({ name }: { name: string }) => <i data-icon={name} /> }));
mock.module('@/client/lilka/components/atoms/Tooltip', () => ({ Tooltip: ({ children }: { children: ReactNode }) => <>{children}</> }));

let container: HTMLDivElement;
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  toggleCodeCalls = 0;
});
afterEach(() => {
  container.remove();
});

it('removes the left threads dock toggle but keeps the right side-panel dock toggle', async () => {
  const { createRoot } = await import('react-dom/client');
  const { ElectronTitlebar } = await import('@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ElectronTitlebar projectId="p1" leftPanel="work" />));
    // The removed left dock used these labels / icons.
    expect(container.querySelector('[aria-label="Show threads"]')).toBeNull();
    expect(container.querySelector('[aria-label="Hide threads"]')).toBeNull();
    expect(container.querySelector('.lk-titlebar-dock-toggle--left')).toBeNull();
    expect(container.querySelector('[data-icon="PanelLeftOpen"]')).toBeNull();
    expect(container.querySelector('[data-icon="PanelLeftClose"]')).toBeNull();
    // The right dock (side panel open/close) remains and is wired.
    const rightDock = container.querySelector<HTMLButtonElement>('.lk-titlebar-dock-toggle--right');
    expect(rightDock).not.toBeNull();
    await act(async () => rightDock?.click());
    expect(toggleCodeCalls).toBe(1);
  } finally {
    await act(async () => root.unmount());
  }
});
