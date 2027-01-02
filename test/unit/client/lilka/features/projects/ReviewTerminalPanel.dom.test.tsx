import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';

let mockTerminals: Array<{ id: string; sessionId: string; label: string }> = [];
const closedIds: string[] = [];
let createCalls = 0;

mock.module('@/client/lilka/features/code/contexts/ProjectContext', () => ({
  useProject: () => ({ projectId: 'proj-term-1' }),
}));

mock.module('@/client/lilka/features/code/contexts/EditorContext', () => ({
  useEditor: () => ({
    openTerminals: mockTerminals,
    closeTerminal: (id: string) => {
      closedIds.push(id);
      mockTerminals = mockTerminals.filter((t) => t.id !== id);
    },
  }),
}));

mock.module('@/client/lilka/features/code/components/organisms/TerminalView/TerminalView', () => ({
  TerminalView: ({ sessionId, active }: { sessionId: string; active: boolean }) =>
    createElement(
      'div',
      {
        'data-mock-terminal': sessionId,
        'data-terminal-active': String(active),
      },
      `TerminalView:${sessionId}`,
    ),
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      terminalRouter: {
        listSessionProcesses: { invalidate: async () => {} },
      },
    }),
    terminalRouter: {
      listSessionProcesses: {
        useQuery: () => ({ data: [], isLoading: false }),
      },
      stopSessionProcess: {
        useMutation: () => ({ mutate: () => {}, isPending: false }),
      },
    },
  },
  trpcClient: {
    terminalRouter: {
      destroySession: { mutate: async () => {} },
    },
  },
}));

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  mockTerminals = [];
  closedIds.length = 0;
  createCalls = 0;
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

describe('ReviewTerminalPanel Files-style list/window switching', () => {
  it('opens exclusively on the terminal list without auto-creating a PTY, switches to single terminal window on click, and returns to list via pinned tab', async () => {
    const [{ createRoot }, { ReviewTerminalPanel }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/projects/views/ReviewTerminalPanel'),
    ]);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    // 1. With 0 terminals: shows only the list empty state and does NOT auto-create
    await act(async () =>
      root.render(
        createElement(ReviewTerminalPanel, {
          visible: true,
          onRequestCreateTerminal: async () => {
            createCalls += 1;
          },
        }),
      ),
    );
    expect(createCalls).toBe(0);
    expect(host.querySelector('[data-terminal-mode="list"]')).not.toBeNull();
    const listSection = host.querySelector('[data-terminal-list-view="true"]') as HTMLElement;
    expect(listSection).not.toBeNull();
    const listHeader = listSection.querySelector('[data-terminal-list-header="true"]');
    expect(listHeader).not.toBeNull();
    expect(listHeader?.textContent).toContain('Terminals');
    const footer = listSection.querySelector('[data-terminal-list-footer="true"]');
    expect(footer).not.toBeNull();
    expect(footer?.getAttribute('data-work-panel-footer')).toBe('true');
    expect(listSection.lastElementChild).toBe(footer);
    expect(footer?.querySelector('input[type="search"]')).not.toBeNull();
    expect(footer?.querySelector('button')).not.toBeNull();

    // 2. With 2 existing terminals: defaults to showing ONLY the list (viewport hidden)
    mockTerminals = [
      { id: 't-1', sessionId: 'sess-1', label: 'Terminal 1' },
      { id: 't-2', sessionId: 'sess-2', label: 'Terminal 2' },
    ];
    await act(async () => root.unmount());
    const root2 = createRoot(host);
    mountedRoots.push({ root: root2, host });

    await act(async () =>
      root2.render(
        createElement(ReviewTerminalPanel, {
          visible: true,
          onRequestCreateTerminal: async () => {
            createCalls += 1;
          },
        }),
      ),
    );

    expect(host.querySelector('[data-terminal-mode="list"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-list-view="true"]')).not.toBeNull();
    const viewportHidden = host.querySelector('[data-terminal-viewport="true"]') as HTMLElement;
    expect(viewportHidden.style.display).toBe('none');

    // 3. Click Terminal 2 row -> switches to dedicated session window showing ONLY Terminal 2 active
    const row2Btn = host.querySelector('[data-terminal-row="t-2"] button[title="Terminal 2"]') as HTMLButtonElement;
    expect(row2Btn).not.toBeNull();
    await act(async () => row2Btn.click());

    expect(host.querySelector('[data-terminal-mode="session"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-list-view="true"]')).toBeNull();
    expect(viewportHidden.style.display).toBe('flex');
    expect(host.querySelector('[data-mock-terminal="sess-2"]')?.getAttribute('data-terminal-active')).toBe('true');
    expect(host.querySelector('[data-mock-terminal="sess-1"]')?.getAttribute('data-terminal-active')).toBe('false');

    // 4. Click pinned Terminal list tab -> returns to list while keeping both PTYs mounted
    const pinnedListTab = host.querySelector('[data-terminal-list-tab="true"]') as HTMLElement;
    expect(pinnedListTab).not.toBeNull();
    expect(pinnedListTab.style.width).toBe('38px');
    expect(pinnedListTab.style.minWidth).toBe('38px');
    expect(pinnedListTab.style.maxWidth).toBe('38px');
    expect(pinnedListTab.style.flex).toBe('0 0 38px');
    await act(async () => pinnedListTab.click());

    expect(host.querySelector('[data-terminal-mode="list"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-list-view="true"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-mock-terminal]')).toHaveLength(2);
  });
});
