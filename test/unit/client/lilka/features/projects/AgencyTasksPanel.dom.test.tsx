import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';

let scope: {
  projectId: string;
  linkedAgencies: Array<{ id: string; name: string }>;
};
const task = {
  id: 'task-one',
  agencyId: 'agency-one',
  projectId: 'project-one',
  input: 'Task for this project',
  status: 'pending',
  createdAt: new Date().toISOString(),
};
const tasks = [
  task,
  {
    ...task,
    id: 'task-two',
    agencyId: 'agency-two',
    input: 'Revisão de contrato',
  },
  {
    ...task,
    id: 'foreign',
    projectId: 'other-project',
    input: 'Foreign project task',
  },
];
const filters: unknown[] = [];
const queryOptions: Array<{
  enabled?: boolean;
  refetchInterval?: number | false;
}> = [];

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({ useActiveProject: () => ({ scope }) }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      taskRouter: { queryTasks: { invalidate: async () => undefined } },
    }),
    taskRouter: {
      queryTasks: {
        useQuery: (filter: unknown, options: { enabled?: boolean; refetchInterval?: number | false }) => {
          filters.push(filter);
          queryOptions.push(options);
          return { data: tasks, isLoading: false, error: null };
        },
      },
    },
  },
}));
mock.module('@/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.js', () => ({
  AgencyKanbanMonitorPane: ({
    agencyId,
    initialTab,
    initialCreateOpen,
    hideCreateButton,
    onSelectTask,
  }: {
    agencyId: string;
    initialTab?: string;
    initialCreateOpen?: boolean;
    hideCreateButton?: boolean;
    onSelectTask: (taskId: string, card: { taskLabel: string }) => void;
  }) => (
    <div
      data-testid="mock-line-monitor"
      data-agency-id={agencyId}
      data-initial-tab={initialTab}
      data-initial-create={String(Boolean(initialCreateOpen))}
      data-hide-create-button={String(Boolean(hideCreateButton))}
    >
      <span>Line monitor: {agencyId}</span>
      <button type="button" onClick={() => onSelectTask('task-one', { taskLabel: 'Task for this project' })}>
        Open task from monitor
      </button>
    </div>
  ),
}));
mock.module('@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel.js', () => ({
  AgencyConversationExecutionPanel: ({
    agencyId,
    linkedTaskId,
    onViewLine,
    onTaskDeleted,
  }: {
    agencyId: string;
    linkedTaskId?: string | null;
    onViewLine?: () => void;
    onTaskDeleted?: () => void;
  }) => (
    <div data-testid="mock-task-execution" data-agency-id={agencyId} data-task-id={linkedTaskId ?? ''}>
      <span>Task execution: {linkedTaskId}</span>
      <button type="button" onClick={onViewLine}>
        View line from execution
      </button>
      <button type="button" onClick={onTaskDeleted}>
        Delete task from execution
      </button>
    </div>
  ),
}));

// React DOM must detect input events after a DOM is available.
const initialBrowser = new Window();
Object.assign(globalThis, {
  window: initialBrowser,
  document: initialBrowser.document,
  navigator: initialBrowser.navigator,
});
const { createRoot } = await import('react-dom/client');
const { AgencyTasksPanel } = await import('@/client/lilka/features/projects/views/AgencyTasksPanel');

let root: Root;
let container: HTMLDivElement;

function Location() {
  const location = useLocation();
  return (
    <output>
      {location.pathname}
      {location.search}
    </output>
  );
}

beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  scope = {
    projectId: 'project-one',
    linkedAgencies: [
      { id: 'agency-one', name: 'Agency One' },
      { id: 'agency-two', name: 'Agency Two' },
    ],
  };
  filters.length = 0;
  queryOptions.length = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function render(initialEntry = '/work?conversation=parent-thread') {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <AgencyTasksPanel />
        <Location />
      </MemoryRouter>,
    ),
  );
}

async function search(value: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('AgencyTasksPanel', () => {
  it('shows only the Lines listing collapsed by default and expands Chat-style task dropdowns on toggle', async () => {
    await render();
    expect(filters[0]).toEqual({
      projectId: 'project-one',
      agencyId: 'agency-one',
    });
    expect(container.querySelector('[data-lines-list-view="true"]')?.textContent).toContain('Agency One');
    expect(container.querySelector('[data-lines-list-view="true"]')?.textContent).toContain('Agency Two');
    // Collapsed by default so the root listing shows only the Lines.
    expect(container.querySelector('#agency-tasks-agency-one')).toBeNull();
    expect(container.querySelector('#agency-tasks-agency-two')).toBeNull();

    // Expand Agency One dropdown -> shows + New task and project-scoped tasks only.
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Show tasks for Agency One"]')?.click());
    const dropdown = container.querySelector<HTMLElement>('#agency-tasks-agency-one');
    expect(dropdown).not.toBeNull();
    expect(dropdown?.textContent).toContain('New task');
    expect(dropdown?.textContent).toContain('Task for this project');
    expect(dropdown?.textContent).not.toContain('Foreign project task');
    expect(dropdown?.textContent).not.toContain('Revisão de contrato');
  });

  it('opens a closable Line detail tab in the right panel without overwriting the Chat route', async () => {
    await render();
    const lineBtn = [...container.querySelectorAll<HTMLButtonElement>('[data-line-id="agency-two"] button')].find((b) => b.textContent?.includes('Agency Two'));
    await act(async () => lineBtn?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const monitor = container.querySelector('[data-testid="mock-line-monitor"]');
    expect(monitor?.getAttribute('data-agency-id')).toBe('agency-two');
    expect(monitor?.getAttribute('data-hide-create-button')).toBe('false');
    // Main Chat URL remains completely untouched.
    expect(container.querySelector('output')?.textContent).toBe('/work?conversation=parent-thread');

    // Opening a task from the Line monitor opens a closable Task tab alongside it.
    await act(async () => monitor?.querySelector<HTMLButtonElement>('button')?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector('[data-testid="mock-task-execution"]')?.getAttribute('data-task-id')).toBe('task-one');

    // Clicking the pinned root tab returns cleanly to the Lines list.
    await act(async () => container.querySelector<HTMLElement>('[data-lines-list-tab="true"]')?.click());
    expect(container.querySelector('[data-work-surface="agency"]')?.getAttribute('data-lines-mode')).toBe('list');
  });

  it('opens the Line tab directly on Tasks -> New task when clicking + New task in the dropdown', async () => {
    await render();
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Show tasks for Agency One"]')?.click());
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="New task for Agency One"]')?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const monitor = container.querySelector('[data-testid="mock-line-monitor"]');
    expect(monitor?.getAttribute('data-agency-id')).toBe('agency-one');
    expect(monitor?.getAttribute('data-initial-tab')).toBe('tasks');
    expect(monitor?.getAttribute('data-initial-create')).toBe('true');
  });

  it('filters by task name (auto-expanding matching lines) and restores the collapsed list on Escape', async () => {
    await render();
    await search('REVISAO');
    expect(container.querySelector('[data-line-id="agency-one"]')).toBeNull();
    expect(container.querySelector('[data-line-id="agency-two"]')).not.toBeNull();
    expect(container.querySelector('#agency-tasks-agency-two')?.textContent).toContain('Revisão de contrato');

    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    await act(async () => input?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[data-line-id="agency-one"]')).not.toBeNull();
    expect(container.querySelector('[data-line-id="agency-two"]')).not.toBeNull();
  });

  it('honors deep-link task URLs in a right-panel tab while preserving the active Chat conversation', async () => {
    await render('/projects/project-one/work?conversation=parent-thread&view=agencies&agency=agency-two&task=task-two');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(container.querySelector('[data-testid="mock-task-execution"]')?.getAttribute('data-task-id')).toBe('task-two');
    // Clicking "View line" from execution switches to the Line tab inside the right panel.
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'View line from execution')?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(container.querySelector('[data-testid="mock-line-monitor"]')?.getAttribute('data-agency-id')).toBe('agency-two');
    expect(container.querySelector('output')?.textContent).toContain('conversation=parent-thread');
  });

  it('deduplicates repeated linked agencies and displays relative time alongside short ID on task rows', async () => {
    scope.linkedAgencies = [
      { id: 'agency-one', name: 'Agency One' },
      { id: 'agency-one', name: 'Agency One' },
      { id: 'agency-two', name: 'Agency Two' },
    ];
    await render();
    expect(container.querySelectorAll('[data-line-id="agency-one"]')).toHaveLength(1);
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Show tasks for Agency One"]')?.click());
    const taskRow = container.querySelector('[data-task-id="task-one"]');
    expect(taskRow?.textContent).toContain('t_task-o');
  });

  it('explains how to enable lines when no agency is linked', async () => {
    scope.linkedAgencies = [];
    await render();
    expect(container.textContent).toContain('Link a line');
    expect(container.querySelector('[data-work-surface="agency"]')).not.toBeNull();
  });

  it('opens the 3-dot action menu on right-click and copies Line or Task ID', async () => {
    const copied: string[] = [];
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied.push(text);
        },
      },
    });
    await render();

    // Right-click a Line row -> opens Line action menu with "Copy line ID"
    const lineItem = container.querySelector<HTMLElement>('[data-line-id="agency-one"]');
    expect(lineItem).not.toBeNull();
    await act(async () => {
      lineItem?.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 120,
          clientY: 160,
        }),
      );
    });
    const copyLineBtn = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.includes('Copy line ID'));
    expect(copyLineBtn).not.toBeNull();
    await act(async () => copyLineBtn?.click());
    expect(copied).toEqual(['agency-one']);

    // Expand Agency One and right-click a Task row -> opens Task menu (not Line menu) with "Copy task ID"
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Show tasks for Agency One"]')?.click());
    const taskItem = container.querySelector<HTMLElement>('[data-task-id="task-one"]');
    expect(taskItem).not.toBeNull();
    await act(async () => {
      taskItem?.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 140,
          clientY: 220,
        }),
      );
    });
    const menuItems = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    const copyTaskBtn = menuItems.find((b) => b.textContent?.includes('Copy task ID'));
    expect(copyTaskBtn).not.toBeNull();
    expect(menuItems.some((b) => b.textContent?.includes('Copy line ID'))).toBe(false);
    await act(async () => copyTaskBtn?.click());
    expect(copied).toEqual(['agency-one', 'task-one']);
  });
});
