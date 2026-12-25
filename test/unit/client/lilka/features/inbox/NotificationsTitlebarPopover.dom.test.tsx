import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AppModeProvider } from '@/client/lilka/contexts/AppModeContext';

const updatedPrefs: Array<Record<string, unknown>> = [];
let prefsState = {
  conversationReply: true,
  needsAttention: true,
  agentMessage: true,
  taskCompleted: true,
  taskFailed: true,
  agencyCompleted: true,
  agencyFailed: true,
  triggerFailed: true,
  improvementProposal: false,
};

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      notificationRouter: {
        queryNotifications: { invalidate: async () => undefined },
        countUnread: { invalidate: async () => undefined },
        queryProjectActivity: { invalidate: async () => undefined },
        getPreferences: { invalidate: async () => undefined },
      },
    }),
    notificationRouter: {
      queryNotifications: { useQuery: () => ({ data: [], isLoading: false }) },
      queryProjectActivity: { useQuery: () => ({ data: { unreadTotal: 0, projects: [] } }) },
      getPreferences: { useQuery: () => ({ data: prefsState, isLoading: false, isError: false }) },
      updatePreferences: {
        useMutation: (opts?: { onSuccess?: () => void }) => ({
          mutate: (patch: Record<string, unknown>) => {
            updatedPrefs.push(patch);
            prefsState = { ...prefsState, ...patch };
            opts?.onSuccess?.();
          },
          isPending: false,
          isError: false,
        }),
      },
      markAsRead: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
      markConversationAsRead: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
      markAllAsRead: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
    },
    projectRouter: {
      queryProjects: { useQuery: () => ({ data: [] }) },
    },
  },
}));

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  updatedPrefs.length = 0;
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

describe('NotificationsTitlebarPopover', () => {
  it('toggles inline Notified events preferences directly inside the bell popover', async () => {
    const [{ createRoot }, { NotificationsTitlebarPopover }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/inbox/NotificationsTitlebarPopover'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () => root.render(createElement(MemoryRouter, null, createElement(AppModeProvider, null, createElement(NotificationsTitlebarPopover)))));

    const trigger = host.querySelector<HTMLButtonElement>('[data-testid="titlebar-notifications-trigger"]');
    expect(trigger).not.toBeNull();
    await act(async () => trigger!.click());

    const settingsBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="notifications-open-settings"]');
    expect(settingsBtn).not.toBeNull();
    await act(async () => settingsBtn!.click());

    const prefsPanel = document.body.querySelector('[data-testid="notifications-preferences-panel"]');
    expect(prefsPanel).not.toBeNull();

    const toggles = [...prefsPanel!.querySelectorAll<HTMLButtonElement>('button[role="switch"]')];
    expect(toggles.length).toBeGreaterThanOrEqual(6);

    await act(async () => toggles[0]!.click());
    expect(updatedPrefs).toHaveLength(1);
    expect(updatedPrefs[0]).toEqual({ conversationReply: false });
  });
});
