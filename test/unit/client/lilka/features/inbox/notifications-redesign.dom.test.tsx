import { afterEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let navigatedTo = '';
const markedReadIds: string[] = [];
const markedConversationIds: string[] = [];
let markAllCalls = 0;
const updatedPreferencePayloads: Array<Record<string, unknown>> = [];

let notificationsData = [
  {
    id: 'n-1',
    type: 'conversation_reply',
    title: 'Investigate billing bug',
    description: 'Root cause found in invoice job.',
    read: false,
    metadata: { projectId: 'proj-tw', projectName: 'TW', conversationId: 'conv-tw-1' },
    createdAt: new Date().toISOString(),
  },
  {
    id: 'n-2',
    type: 'agency_completed',
    title: 'Deploy Line completed',
    description: 'All checks passed.',
    read: true,
    metadata: { projectId: 'proj-lilka', projectName: 'Lilka', agencyId: 'ag-1', taskId: 'task-1' },
    createdAt: new Date().toISOString(),
  },
];

let projectActivityData = {
  unreadTotal: 1,
  projects: [
    { projectId: 'proj-tw', runningConversations: 1, runningTasks: 0, unreadCount: 1 },
    { projectId: 'proj-lilka', runningConversations: 0, runningTasks: 0, unreadCount: 0 },
  ],
};

let preferencesData = {
  id: 'pref-1',
  taskCompleted: true,
  taskFailed: true,
  triggerFailed: true,
  agentMessage: true,
  conversationReply: true,
  needsAttention: true,
  improvementProposal: true,
  autoApplyImprovementProposals: false,
  agencyCompleted: true,
  agencyFailed: true,
};

const PROJECTS = [
  { id: 'proj-lilka', name: 'Lilka', updatedAt: '2026-12-25T18:00:00.000Z' },
  { id: 'proj-tw', name: 'TW', updatedAt: '2026-12-25T17:00:00.000Z' },
];

mock.module('react-router-dom', () => ({
  useNavigate: () => (path: string) => {
    navigatedTo = path;
  },
  useLocation: () => ({ pathname: '/projects/proj-lilka/work', search: '' }),
  useSearchParams: () => [new URLSearchParams(), () => undefined],
  useParams: () => ({}),
  useInRouterContext: () => true,
  Navigate: ({ to }: { to: string }) => {
    navigatedTo = to;
    return null;
  },
  Link: ({ children, to, ...rest }: any) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  NavLink: ({ children, to, ...rest }: any) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

mock.module('@/client/lilka/contexts/AppModeContext', () => ({
  useAppMode: () => ({ mode: 'projects', setMode: () => undefined }),
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      notificationRouter: {
        queryNotifications: { invalidate: async () => undefined },
        countUnread: { invalidate: async () => undefined },
        queryProjectActivity: { invalidate: async () => undefined },
        getPreferences: { invalidate: async () => undefined },
      },
      projectRouter: {
        queryProjectById: { prefetch: async () => undefined },
        getProjectSyncState: { prefetch: async () => undefined },
      },
      taskRouter: { queryTaskById: { fetch: async () => null } },
      lineRouter: { queryLineById: { fetch: async () => ({ projectId: 'proj-lilka' }) } },
    }),
    notificationRouter: {
      queryNotifications: { useQuery: () => ({ data: notificationsData, isLoading: false }) },
      queryProjectActivity: { useQuery: () => ({ data: projectActivityData, isLoading: false }) },
      getPreferences: { useQuery: () => ({ data: preferencesData, isLoading: false, isError: false }) },
      updatePreferences: {
        useMutation: () => ({
          isPending: false,
          isError: false,
          error: null,
          mutate: (payload: Record<string, unknown>) => {
            updatedPreferencePayloads.push(payload);
            preferencesData = { ...preferencesData, ...payload } as typeof preferencesData;
          },
        }),
      },
      markAsRead: {
        useMutation: () => ({
          isPending: false,
          mutate: ({ id }: { id: string }) => {
            markedReadIds.push(id);
          },
        }),
      },
      markConversationAsRead: {
        useMutation: () => ({
          isPending: false,
          mutate: ({ conversationId }: { conversationId: string }) => {
            markedConversationIds.push(conversationId);
          },
        }),
      },
      markAllAsRead: {
        useMutation: () => ({
          isPending: false,
          mutate: () => {
            markAllCalls++;
          },
        }),
      },
    },
    projectRouter: {
      queryProjects: { useQuery: () => ({ data: PROJECTS, isLoading: false }) },
    },
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: null, isLoading: false }) },
    },
  },
  trpcClient: {
    notificationRouter: {
      reportActiveContext: { mutate: async () => ({ success: true }) },
      markConversationAsRead: { mutate: async () => ({ success: true }) },
    },
  },
  apiTrpc: {},
  apiTrpcClient: {},
  codingAgentsTrpc: {},
  codingAgentsTrpcClient: {},
  ServiceProvider: ({ children }: any) => children,
  setApiTokenGetter: () => undefined,
}));

const { NotificationsTitlebarPopover } = await import('@/client/lilka/features/inbox/NotificationsTitlebarPopover');
const { ProjectSwitcherDropdown } = await import('@/client/lilka/features/projects/components/ProjectSwitcherDropdown');

function mountDom() {
  const win = new Window({ url: 'http://localhost/projects/proj-lilka/work' });
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    Node: win.Node,
    MouseEvent: win.MouseEvent,
    KeyboardEvent: win.KeyboardEvent,
    CustomEvent: win.CustomEvent,
    navigator: win.navigator,
  });
  const container = win.document.createElement('div');
  win.document.body.appendChild(container);
  return { win, container };
}

afterEach(() => {
  navigatedTo = '';
  markedReadIds.length = 0;
  markedConversationIds.length = 0;
  markAllCalls = 0;
  updatedPreferencePayloads.length = 0;
  notificationsData = [
    {
      id: 'n-1',
      type: 'conversation_reply',
      title: 'Investigate billing bug',
      description: 'Root cause found in invoice job.',
      read: false,
      metadata: { projectId: 'proj-tw', projectName: 'TW', conversationId: 'conv-tw-1' },
      createdAt: new Date().toISOString(),
    },
    {
      id: 'n-2',
      type: 'agency_completed',
      title: 'Deploy Line completed',
      description: 'All checks passed.',
      read: true,
      metadata: { projectId: 'proj-lilka', projectName: 'Lilka', agencyId: 'ag-1', taskId: 'task-1' },
      createdAt: new Date().toISOString(),
    },
  ];
  projectActivityData = {
    unreadTotal: 1,
    projects: [
      { projectId: 'proj-tw', runningConversations: 1, runningTasks: 0, unreadCount: 1 },
      { projectId: 'proj-lilka', runningConversations: 0, runningTasks: 0, unreadCount: 0 },
    ],
  };
});

describe('Notifications redesign UI', () => {
  it('renders the top-right bell popover with filters, mark all as read, project badge, and navigates to the conversation on click', async () => {
    const { win, container } = mountDom();
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(container);

    await act(async () => {
      root.render(<NotificationsTitlebarPopover />);
    });

    const trigger = win.document.querySelector<HTMLButtonElement>('[data-testid="titlebar-notifications-trigger"]');
    expect(trigger).not.toBeNull();
    expect(win.document.querySelector('[data-testid="titlebar-notifications-badge"]')?.textContent).toBe('1');

    await act(async () => {
      trigger?.click();
    });

    const popover = win.document.querySelector('[data-testid="titlebar-notifications-popover"]');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain('TW');
    expect(popover?.textContent).toContain('Investigate billing bug');
    expect(popover?.textContent).toContain('Deploy Line completed');

    // Filter to Unread only
    const unreadFilter = win.document.querySelector<HTMLButtonElement>('[data-testid="notifications-filter-unread"]');
    await act(async () => {
      unreadFilter?.click();
    });
    expect(popover?.textContent).toContain('Investigate billing bug');
    expect(popover?.textContent).not.toContain('Deploy Line completed');

    // Mark all as read button works
    const markAllBtn = win.document.querySelector<HTMLButtonElement>('[data-testid="notifications-mark-all-read"]');
    await act(async () => {
      markAllBtn?.click();
    });
    expect(markAllCalls).toBe(1);

    // Clicking the conversation notification marks conversation read and routes to TW's conversation
    const item = win.document.querySelector<HTMLButtonElement>('[data-testid="notification-item-n-1"]');
    await act(async () => {
      item?.click();
    });
    expect(markedConversationIds).toEqual(['conv-tw-1']);
    expect(navigatedTo).toBe('/projects/proj-tw/work?conversation=conv-tw-1');

    await act(async () => root.unmount());
    await win.happyDOM.close();
  });

  it('shows a discrete activity dot on the closed project dropdown and separate running + unread indicators inside the list', async () => {
    const { win, container } = mountDom();
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(container);

    await act(async () => {
      root.render(<ProjectSwitcherDropdown currentProjectId="proj-lilka" currentProjectName="Lilka" />);
    });

    const closedDot = win.document.querySelector('[data-testid="project-switcher-other-activity-dot"]');
    expect(closedDot).not.toBeNull();
    expect(closedDot?.getAttribute('data-running')).toBe('true');
    expect(closedDot?.getAttribute('data-unread')).toBe('true');

    // Open dropdown
    const trigger = win.document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    await act(async () => {
      trigger?.click();
    });

    expect(win.document.querySelector('[data-testid="project-switcher-running-proj-tw"]')).not.toBeNull();
    expect(win.document.querySelector('[data-testid="project-switcher-unread-proj-tw"]')?.textContent).toBe('1');
    expect(win.document.querySelector('[data-testid="project-switcher-running-proj-lilka"]')).toBeNull();
    expect(win.document.querySelector('[data-testid="project-switcher-unread-proj-lilka"]')).toBeNull();

    await act(async () => root.unmount());
    await win.happyDOM.close();
  });

  it('groups Notified events into 3 categories inside the popover preferences and updates preferences on toggle', async () => {
    const { win, container } = mountDom();
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(container);

    await act(async () => {
      root.render(<NotificationsTitlebarPopover />);
    });

    const trigger = win.document.querySelector<HTMLButtonElement>('[data-testid="titlebar-notifications-trigger"]');
    await act(async () => {
      trigger?.click();
    });

    const settingsBtn = win.document.querySelector<HTMLButtonElement>('[data-testid="notifications-open-settings"]');
    expect(settingsBtn).not.toBeNull();
    await act(async () => {
      settingsBtn?.click();
    });

    const popover = win.document.querySelector('[data-testid="titlebar-notifications-popover"]');
    const text = popover?.textContent ?? '';
    expect(text).toContain('Conversations & Agents');
    expect(text).toContain('Executions');
    expect(text).toContain('System & Suggestions');
    expect(text).toContain('Unread reply / Agent finished');
    expect(text).toContain('Needs attention / Approval');
    expect(text).toContain('Line failure');

    const toggle = win.document.querySelector<HTMLButtonElement>('button[aria-label="Unread reply / Agent finished"]');
    expect(toggle).not.toBeNull();
    await act(async () => {
      toggle?.click();
    });
    expect(updatedPreferencePayloads).toEqual([{ conversationReply: false }]);

    await act(async () => root.unmount());
    await win.happyDOM.close();
  });

  it('renders a compact empty state inside the popover and hides the unread badge when there are no notifications', async () => {
    notificationsData = [];
    projectActivityData = { unreadTotal: 0, projects: [] };
    const { win, container } = mountDom();
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(container);

    await act(async () => {
      root.render(<NotificationsTitlebarPopover />);
    });

    expect(win.document.querySelector('[data-testid="titlebar-notifications-badge"]')).toBeNull();

    const trigger = win.document.querySelector<HTMLButtonElement>('[data-testid="titlebar-notifications-trigger"]');
    await act(async () => {
      trigger?.click();
    });

    const empty = win.document.querySelector('[data-testid="notifications-empty-state"]');
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toContain('No notifications yet');

    await act(async () => root.unmount());
    await win.happyDOM.close();
  });
});
