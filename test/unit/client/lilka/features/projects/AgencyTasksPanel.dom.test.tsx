import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';

let scope: { projectId: string; linkedAgencies: Array<{ id: string; name: string }> };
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
  { ...task, id: 'task-two', agencyId: 'agency-two', input: 'Revisão de contrato' },
  { ...task, id: 'foreign', projectId: 'other-project', input: 'Foreign project task' },
];
const kanban = { tasks: [], agencyName: 'Agency One' };
const filters: unknown[] = [];
const liveOptions: Array<{ subscribeToVisibleTasks?: boolean }> = [];
const queryOptions: Array<{ refetchInterval?: number | false }> = [];
const utils = { taskRouter: { queryTasks: { invalidate: async () => undefined } } };
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({ useActiveProject: () => ({ scope }) }));
mock.module('@/client/lilka/hooks/useAgencyKanban', () => ({
  useAgencyKanban: (_id: string, options: { subscribeToVisibleTasks?: boolean }) => {
    liveOptions.push(options);
    return kanban;
  },
  isTaskArchived: () => false,
}));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    taskRouter: {
      queryTasks: {
        useQuery: (filter: unknown, options: { refetchInterval?: number | false }) => {
          filters.push(filter);
          queryOptions.push(options);
          return { data: tasks, isLoading: false, error: null };
        },
      },
    },
  },
}));
mock.module('@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm', () => ({
  AgencyTaskCreateForm: ({ projectId, onCreated }: { projectId: string; onCreated: (task: unknown) => void }) => (
    <button type="button" onClick={() => onCreated(task)}>
      Create for {projectId}
    </button>
  ),
}));
mock.module('@/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.js', () => ({
  AgencyTaskHistoryModal: ({ taskId, projectId, onClose, inline }: { taskId: string; projectId: string; onClose: () => void; inline?: boolean }) => (
    <div role="dialog" data-inline={String(inline)}>
      {taskId} {projectId}
      <button type="button" onClick={onClose}>
        Close task
      </button>
    </div>
  ),
}));
// React DOM must detect input events after a DOM is available.
const initialBrowser = new Window();
Object.assign(globalThis, { window: initialBrowser, document: initialBrowser.document, navigator: initialBrowser.navigator });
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
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function render() {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/work?conversation=parent-thread']}>
        <AgencyTasksPanel />
        <Location />
      </MemoryRouter>,
    ),
  );
}
async function click(text: string) {
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === text)?.click());
}

function visibleGroup(agencyId: string) {
  return !container.querySelector(`#agency-tasks-${agencyId}`)?.parentElement?.hidden;
}
async function search(value: string) {
  const input = container.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('AgencyTasksPanel', () => {
  it('lists only project tasks using a server-side project and agency filter', async () => {
    await render();
    expect(liveOptions.every((options) => options.subscribeToVisibleTasks === false)).toBe(true);
    expect(queryOptions[0].refetchInterval).toBe(10_000);
    expect(filters[0]).toEqual({ projectId: 'project-one', agencyId: 'agency-one' });
    expect(container.textContent).toContain('Task for this project');
    expect(container.textContent).not.toContain('Foreign project task');
    const footer = container.querySelector('[data-work-surface="agency"]')?.lastElementChild;
    expect(footer?.querySelector('input[type="search"]')).not.toBeNull();
    expect(footer?.querySelector('button')).toBeNull();
    expect(container.querySelector('button[aria-label="New task for Agency One"]')?.textContent).toBe('');
  });
  it('creates from the panel, opens the created task, and preserves the active thread', async () => {
    await render();
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="New task for Agency One"]')?.click());
    expect(container.textContent).toContain('Create for project-one');
    await click('Create for project-one');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('task-one project-one');
    expect(container.querySelector('output')?.textContent).toContain('conversation=parent-thread');
    expect(container.querySelector('output')?.textContent).toContain('task=task-one');
    await click('Close task');
    expect(container.querySelector('output')?.textContent).not.toContain('task=');
  });
  it('keeps tasks in their own agency and collapses each agency independently', async () => {
    await render();
    const first = container.querySelector<HTMLElement>('#agency-tasks-agency-one')!;
    const second = container.querySelector<HTMLElement>('#agency-tasks-agency-two')!;
    expect(first.textContent).toContain('Task for this project');
    expect(first.textContent).not.toContain('Revisão de contrato');
    expect(second.textContent).toContain('Revisão de contrato');
    expect(second.textContent).not.toContain('Task for this project');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Agency One"]')!.click());
    expect(first.hidden).toBe(true);
    expect(second.hidden).toBe(false);
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="New task for Agency One"]')!.click());
    expect(first.hidden).toBe(false);
    expect(first.textContent).toContain('Create for project-one');
  });
  it('filters by task name across agencies and restores the list on Escape', async () => {
    await render();
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-controls="agency-tasks-agency-two"]')?.click());
    expect(container.querySelector<HTMLElement>('#agency-tasks-agency-two')?.hidden).toBe(true);
    await search('REVISAO');
    expect(visibleGroup('agency-one')).toBe(false);
    expect(visibleGroup('agency-two')).toBe(true);
    expect(container.querySelector<HTMLElement>('#agency-tasks-agency-two')?.hidden).toBe(false);
    expect(container.querySelector('#agency-tasks-agency-two')?.textContent).toContain('Revisão de contrato');
    const input = container.querySelector('input');
    await act(async () => input?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(visibleGroup('agency-one')).toBe(true);
    expect(visibleGroup('agency-two')).toBe(true);
  });
  it('filters by agency name, reports no results, and keeps creation available', async () => {
    await render();
    await search('agency two');
    expect(visibleGroup('agency-one')).toBe(false);
    expect(visibleGroup('agency-two')).toBe(true);
    await search('unknown');
    expect(container.querySelector('[role="status"]')?.textContent).toContain('No tasks or agencies found');
    await search('');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="New task for Agency One"]')?.click());
    expect(container.querySelector('input')?.value).toBe('');
    expect(container.textContent).toContain('Create for project-one');
    expect(container.querySelector('output')?.textContent).toContain('conversation=parent-thread');
  });
  it('opens the operational workflow using the agency eye icon', async () => {
    await render();
    expect(container.querySelector('button[aria-label="View agency Agency Two"]')?.textContent).toBe('');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="View agency Agency Two"]')?.click());
    expect(container.querySelector('output')?.textContent).toBe('/projects/project-one/work?view=agencies&agency=agency-two');
  });
  it('closes the agency visualization when the eye icon is toggled while viewing that agency', async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/projects/project-one/work?view=agencies&agency=agency-two&task=task-two']}>
          <AgencyTasksPanel />
          <Location />
        </MemoryRouter>,
      ),
    );
    const eye = container.querySelector<HTMLButtonElement>('button[aria-label="View agency Agency Two"]');
    expect(eye?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => eye?.click());
    // Returns to the normal work surface, dropping the agency view and its selection.
    const output = container.querySelector('output')?.textContent ?? '';
    expect(output.startsWith('/projects/project-one/work')).toBe(true);
    expect(output).not.toContain('view=agencies');
    expect(output).not.toContain('agency=agency-two');
    expect(output).not.toContain('task=task-two');
  });
  it('opens existing task details when its row is selected', async () => {
    await render();
    await act(async () => container.querySelector<HTMLButtonElement>('[data-task-id="task-two"]')?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('task-two project-one');
    expect(container.querySelector('[role="dialog"]')?.getAttribute('data-inline')).toBe('true');
    expect(container.querySelector('output')?.textContent).toContain('conversation=parent-thread');
  });
  it('explains how to enable tasks when no agency is linked', async () => {
    scope.linkedAgencies = [];
    await render();
    expect(container.querySelector('button[aria-label="New task"]')).toBeNull();
    expect(container.textContent).toContain('Link an agency');
    expect(container.querySelector('[data-work-surface="agency"]')).not.toBeNull();
  });
  it('keeps an empty agency minimal without the empty-task message', async () => {
    scope.linkedAgencies = [{ id: 'empty-agency', name: 'Empty Agency' }];
    await render();
    expect(container.textContent).not.toContain('No tasks in this project');
    expect(container.querySelector('button[aria-label="New task for Empty Agency"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="View agency Empty Agency"]')).not.toBeNull();
  });
});
