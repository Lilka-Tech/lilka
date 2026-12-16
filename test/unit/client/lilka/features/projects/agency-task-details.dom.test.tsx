import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { setUiLanguage, UI_LANGUAGE } from '@/client/lilka/i18n';

const task = {
  id: 'task-current',
  agencyId: 'agency-one',
  projectId: 'project-one' as string | null,
  status: 'completed',
  input: 'Current task details',
  createdAt: new Date().toISOString(),
};
let query: { data: typeof task | null | undefined; isLoading: boolean; error: Error | null; refetch: () => Promise<void> };
let previousTimeline: typeof task | null;
const retry = mock(async () => {});
const cancelTask = mock(() => {});
mock.module('@/client/lilka/hooks/useAgencyKanban', () => ({
  useAgencyKanban: () => ({ tasks: [task], steps: [], entryStepId: null, isLoading: false, agencyName: 'Agency One', cancelTask, isActionPending: false }),
}));
mock.module('@/client/lilka/features/task-workflow/hooks/useLiveTaskProgress', () => ({
  useLiveTaskProgress: () => ({ lines: [], timelineTask: previousTimeline }),
}));
mock.module('@/client/lilka/features/task-workflow/components/TaskExecutionHistory', () => ({
  TaskExecutionHistory: ({ task: selected }: { task: typeof task }) => <div data-testid="task-detail">{selected.input}</div>,
}));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    taskRouter: {
      queryTaskById: { useQuery: () => query },
      queryTaskByIdMetadata: { useQuery: () => query },
      queryTaskExecutionTimeline: { useQuery: () => ({ data: { messages: [] } }) },
    },
    agentRouter: { queryAgents: { useQuery: () => ({ data: [] }) } },
  },
}));
const { AgencyConversationExecutionPanel } = await import(
  '@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel'
);
let root: Root;
let container: HTMLDivElement;
let browser: Window;
let previousLanguage: typeof UI_LANGUAGE;
beforeEach(() => {
  previousLanguage = UI_LANGUAGE;
  setUiLanguage('en');
  browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, HTMLElement: browser.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  query = { data: task, error: null, isLoading: false, refetch: retry };
  previousTimeline = null;
  retry.mockClear();
  cancelTask.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  browser.close();
  setUiLanguage(previousLanguage);
});
async function render() {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <AgencyConversationExecutionPanel agencyId="agency-one" projectId="project-one" linkedTaskId="task-current" hideHeader />
      </MemoryRouter>,
    ),
  );
}
describe('task detail loading', () => {
  it('shows the requested task instead of an older timeline snapshot', async () => {
    previousTimeline = { ...task, id: 'previous-task', input: 'Previous task details' };
    await render();
    expect(container.textContent).toContain('Current task details');
    expect(container.textContent).not.toContain('Previous task details');
  });
  it('exposes cancellation in Work even when its main header is hidden', async () => {
    query.data = { ...task, status: 'running' };
    await render();
    const button = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Cancel'));
    expect(button).not.toBeUndefined();
    await act(async () => button?.click());
    expect(cancelTask).toHaveBeenCalledWith('task-current');
  });
  it('reports lookup failures with a retry action instead of a fake pending task', async () => {
    query = { ...query, data: undefined, error: new Error('Task lookup failed') };
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Task lookup failed');
    expect(container.querySelector('[data-testid="task-detail"]')).toBeNull();
    await act(async () => container.querySelector('button')?.click());
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('reports missing tasks rather than rendering the linked-task placeholder', async () => {
    query.data = null;
    await render();
    expect(container.querySelector('[data-testid="task-detail"]')).toBeNull();
    expect(container.querySelector('button')).not.toBeNull();
  });
  it('does not show another project task from a direct query parameter', async () => {
    query.data = { ...task, projectId: 'foreign-project' };
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('another project');
    expect(container.querySelector('[data-testid="task-detail"]')).toBeNull();
  });
  it('rejects a global task opened inside a project', async () => {
    query.data = { ...task, projectId: null };
    await render();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="task-detail"]')).toBeNull();
  });
  it('rejects another agency task in the same project', async () => {
    query.data = { ...task, agencyId: 'foreign-agency' };
    await render();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="task-detail"]')).toBeNull();
  });
});
