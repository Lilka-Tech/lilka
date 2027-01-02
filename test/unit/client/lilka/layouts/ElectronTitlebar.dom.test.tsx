import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

mock.module('@/client/lilka/features/projects/components/ProjectSwitcherDropdown', () => ({
  ProjectSwitcherDropdown: () => createElement('div', { 'data-testid': 'project-switcher-stub' }),
}));
mock.module('@/client/lilka/features/ambient-capture/HandoffTitlebarMenu', () => ({
  HandoffTitlebarMenu: () => createElement('button', { type: 'button', 'data-testid': 'titlebar-handoff-trigger' }),
}));
mock.module('@/client/lilka/features/inbox/NotificationsTitlebarPopover', () => ({
  NotificationsTitlebarPopover: () => null,
}));

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  happyWindow = new Window();
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    HTMLElement: happyWindow.HTMLElement,
    Node: happyWindow.Node,
    SVGElement: happyWindow.SVGElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.happyDOM.abort();
  happyWindow = null;
});

async function renderTitlebar(props: { projectId: string | null; leftPanel: 'none' | 'work' | 'harness-sections'; isHarness?: boolean }) {
  const [{ createRoot }, { AppModeProvider }, { WorkspaceChromeProvider }, { ElectronTitlebar }] = await Promise.all([
    import('react-dom/client'),
    import('@/client/lilka/contexts/AppModeContext'),
    import('@/client/lilka/contexts/WorkspaceChromeContext'),
    import('@/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar'),
  ]);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push({ root, host });
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          AppModeProvider,
          null,
          createElement(WorkspaceChromeProvider, null, createElement(ElectronTitlebar, { projectTitle: props.projectId ? 'Lilka' : null, ...props })),
        ),
      ),
    ),
  );
  return host;
}

describe('ElectronTitlebar harness toggle icon', () => {
  it('shows the Settings gear icon on work and Chat icon inside Harness without aria-pressed highlight, placed left of the project dropdown in a boxed group, while keeping Home/Recordings unboxed', async () => {
    const workHost = await renderTitlebar({ projectId: 'proj-1', leftPanel: 'work', isHarness: false });
    const workGroup = workHost.querySelector('.lk-electron-titlebar__nav--primary .lk-electron-titlebar__group');
    expect(workGroup).not.toBeNull();
    const workToggle = workGroup?.querySelector('[data-testid="titlebar-surface-switch"]');
    const workSwitcher = workGroup?.querySelector('[data-testid="project-switcher-stub"]');
    expect(workToggle).not.toBeNull();
    expect(workSwitcher).not.toBeNull();
    expect(workToggle?.getAttribute('aria-pressed')).toBeNull();
    expect(workToggle?.querySelector('svg')?.classList.contains('lucide-settings')).toBe(true);
    // Surface switch button must appear before (to the left of) the project dropdown inside the same box.
    expect(Boolean(workToggle && workSwitcher && workToggle.compareDocumentPosition(workSwitcher) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // Right actions (Recordings + Home) must NOT be wrapped in a boxed group.
    expect(workHost.querySelector('.lk-electron-titlebar__actions .lk-electron-titlebar__group')).toBeNull();
    expect(workHost.querySelector('.lk-electron-titlebar__actions a[href="/projects"]')).not.toBeNull();

    const harnessHost = await renderTitlebar({ projectId: 'proj-1', leftPanel: 'harness-sections', isHarness: true });
    const harnessToggle = harnessHost.querySelector('[data-testid="titlebar-surface-switch"]');
    expect(harnessToggle).not.toBeNull();
    expect(harnessToggle?.getAttribute('aria-pressed')).toBeNull();
    expect(harnessToggle?.querySelector('svg')?.classList.contains('lucide-message-square')).toBe(true);
  });

  it('omits the empty left boxed group on Home when no project is active', async () => {
    const homeHost = await renderTitlebar({ projectId: null, leftPanel: 'none', isHarness: false });
    expect(homeHost.querySelector('.lk-electron-titlebar__group')).toBeNull();
    expect(homeHost.querySelector('[data-testid="titlebar-surface-switch"]')).toBeNull();
    expect(homeHost.querySelector('.lk-electron-titlebar__actions a[href="/projects"]')).not.toBeNull();
  });

  it('still shows the unhighlighted Chat icon inside Harness routes that have no left sidebar', async () => {
    const harnessNoSidebarHost = await renderTitlebar({ projectId: 'proj-1', leftPanel: 'none', isHarness: true });
    const toggle = harnessNoSidebarHost.querySelector('[data-testid="titlebar-surface-switch"]');
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute('aria-pressed')).toBeNull();
    expect(toggle?.querySelector('svg')?.classList.contains('lucide-message-square')).toBe(true);
  });
});
