import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement, useCallback, useState } from 'react';
import type { Root } from 'react-dom/client';

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useActiveProject: () => ({ projectId: 'proj-nav-1', scope: null }),
  useOptionalActiveProject: () => ({ projectId: 'proj-nav-1', scope: null }),
}));

mock.module('@/client/lilka/contexts/WorkspaceChromeContext', () => ({
  useWorkspaceChrome: () => ({
    setCodeSidebarHidden: () => {},
  }),
}));

beforeEach(() => {
  happyWindow = new Window();
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    HTMLElement: happyWindow.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  const { resetWorkAuxiliaryNavigation } = await import('@/client/lilka/features/projects/views/workAuxiliaryNavigation');
  resetWorkAuxiliaryNavigation();
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.happyDOM.abort();
  happyWindow = null;
});

describe('workAuxiliaryNavigation one-shot contract', () => {
  it('consumes each panel navigation request once and never replays it when searchParams/onSelect changes', async () => {
    const [{ createRoot }, { useOpenWorkPanel, useWorkAuxiliaryNavigation }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/projects/views/workAuxiliaryNavigation'),
    ]);

    const received: string[] = [];
    let triggerOpenPanel: ((view: 'files' | 'subagents' | 'tasks') => void) | null = null;
    let simulateUrlChange: (() => void) | null = null;

    function Probe() {
      const [urlTick, setUrlTick] = useState(0);
      const openWorkPanel = useOpenWorkPanel();
      triggerOpenPanel = openWorkPanel;
      simulateUrlChange = () => setUrlTick((n) => n + 1);

      // Mirrors WorkspaceFilesPanel where selectAuxiliaryView changes identity on every searchParams update
      const onSelect = useCallback(
        (view: string) => {
          void urlTick;
          received.push(view);
        },
        [urlTick],
      );
      useWorkAuxiliaryNavigation(onSelect);
      return createElement('div', null, `tick:${urlTick}`);
    }

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => root.render(createElement(Probe)));

    // 1. Trigger a one-shot panel navigation (e.g. opening side-chats or files)
    await act(async () => {
      triggerOpenPanel?.('subagents');
    });
    expect(received).toEqual(['subagents']);

    // 2. Simulate navigating to ?view=agencies&agency=X (changes searchParams -> new onSelect identity)
    await act(async () => {
      simulateUrlChange?.();
    });
    await act(async () => {
      simulateUrlChange?.();
    });

    // Must NOT replay 'subagents' (which previously deleted ?view=agencies and bounced to Files!)
    expect(received).toEqual(['subagents']);
  });
});
