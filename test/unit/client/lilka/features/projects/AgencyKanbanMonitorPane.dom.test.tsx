import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import type { TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

const LINE_ID = 'line-feature-delivery';
const PROJECT_ID = 'project-1';

const STEP_PLAN = 'step-plan';
const STEP_PARALLEL = 'step-parallel';
const STEP_BACKEND = 'step-backend';
const STEP_FRONTEND = 'step-frontend';
const STEP_GATE = 'step-gate';
const STEP_SUMMARY = 'step-summary';
const STEP_COMPLETED = 'step-completed';
const STEP_FAILED = 'step-failed';

function makeStep(overrides: Partial<StepResponse> & { id: string; name: string }): StepResponse {
  return {
    agencyId: LINE_ID,
    description: '',
    agentId: null,
    subAgencyId: null,
    parentId: null,
    stepKind: 'standard',
    allowedNextStepIds: [],
    maxRetries: 1,
    numberOfReexecutions: 0,
    orderIndex: 0,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  } as unknown as StepResponse;
}

const STEPS: StepResponse[] = [
  makeStep({
    id: STEP_PLAN,
    name: 'Architecture Plan',
    description: 'Defines tRPC contracts, UI states, and test matrix.',
    agentId: 'agent-arch',
    allowedNextStepIds: [STEP_PARALLEL, STEP_FAILED],
  }),
  makeStep({
    id: STEP_PARALLEL,
    name: 'Parallel Implementation',
    description: 'Runs Frontend Engineer and Backend Engineer in parallel branches before converging.',
    allowedNextStepIds: [STEP_GATE],
  }),
  makeStep({
    id: STEP_BACKEND,
    name: 'Backend Track',
    description: 'Adds listSessionProcesses and stopSessionProcess to TerminalRouter.',
    agentId: 'agent-be',
    parentId: STEP_PARALLEL,
  }),
  makeStep({
    id: STEP_FRONTEND,
    name: 'Frontend Track',
    description: 'Builds ReviewTerminalPanel list + process dropdown and cleans MessagesList.',
    agentId: 'agent-fe',
    parentId: STEP_PARALLEL,
  }),
  makeStep({
    id: STEP_GATE,
    name: 'Security & QA Sub-Line Gate',
    description: 'Delegates verification to the nested Security & QA Sub-Line.',
    stepKind: 'quality_gate',
    subAgencyId: 'subline-sec-qa',
    allowedNextStepIds: [STEP_SUMMARY],
  }),
  makeStep({
    id: STEP_SUMMARY,
    name: 'Release Summary',
    description: 'Synthesizes changes, test evidence, and dotagents verification report.',
    agentId: 'agent-arch',
    allowedNextStepIds: [STEP_COMPLETED, STEP_FAILED],
  }),
  makeStep({ id: STEP_COMPLETED, name: 'Completed', stepKind: 'final' }),
  makeStep({ id: STEP_FAILED, name: 'Failed', stepKind: 'fail' }),
];

const TASKS: TaskLike[] = [
  {
    id: '555555-aaaa-bbbb',
    agencyId: LINE_ID,
    projectId: PROJECT_ID,
    stepId: STEP_COMPLETED,
    status: 'completed',
    input: 'Ship terminal process inspector',
    createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: '666666-cccc-dddd',
    agencyId: LINE_ID,
    projectId: PROJECT_ID,
    stepId: STEP_GATE,
    status: 'failed',
    input: 'Migrate legacy auth cookies',
    createdAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
  },
];

let mockTasks: TaskLike[] = TASKS;

mock.module('@/client/lilka/hooks/useAgencyKanban', () => ({
  useAgencyKanban: () => ({
    columns: [],
    tasks: mockTasks,
    steps: STEPS,
    isLoading: false,
    agencyName: 'Feature Delivery Line',
    entryStepId: STEP_PLAN,
    agentOptions: [
      { id: 'agent-arch', name: 'Architect' },
      { id: 'agent-be', name: 'Backend Engineer' },
      { id: 'agent-fe', name: 'Frontend Engineer' },
    ],
  }),
}));

mock.module('@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm', () => ({
  AgencyTaskCreateForm: ({ agencyId, projectId, onCreated }: { agencyId: string; projectId?: string | null; onCreated?: (task: TaskLike) => void }) => (
    <div data-testid="mock-task-create-form">
      <button
        type="button"
        onClick={() =>
          onCreated?.({
            id: '777777-eeee-ffff',
            agencyId,
            projectId: projectId ?? PROJECT_ID,
            stepId: STEP_PLAN,
            status: 'running',
            input: 'Newly created task',
            createdAt: new Date().toISOString(),
          })
        }
      >
        Submit mock task
      </button>
    </div>
  ),
}));

mock.module('@/client/lilka/service', () => ({
  trpcClient: {},
  apiTrpcClient: {},
  trpc: {
    useUtils: () => ({ taskRouter: { queryTasks: { invalidate: async () => undefined } } }),
    lineRouter: {
      queryLineById: {
        useQuery: () => ({
          data: {
            id: LINE_ID,
            name: 'Feature Delivery Line',
            description: 'Architecture planning, parallel Frontend + Backend implementation, and Security & QA sub-line gate.',
          },
        }),
      },
    },
  },
}));

const initialBrowser = new Window();
Object.assign(globalThis, { window: initialBrowser, document: initialBrowser.document, navigator: initialBrowser.navigator });
const { createRoot } = await import('react-dom/client');
const { AgencyKanbanMonitorPane } = await import('@/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane');

let root: Root;
let container: HTMLDivElement;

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
    KeyboardEvent: browser.KeyboardEvent,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mockTasks = TASKS;
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function renderMonitor(onSelectTask: (taskId: string, card: StepExecutionCardData) => void = () => {}) {
  await act(async () => {
    root.render(<AgencyKanbanMonitorPane agencyId={LINE_ID} projectId={PROJECT_ID} onSelectTask={onSelectTask} />);
  });
}

describe('AgencyKanbanMonitorPane', () => {
  it('renders a minimalist header without Configure buttons and displays Tasks metrics', async () => {
    await renderMonitor();

    expect(container.querySelector('h1')?.textContent).toBe('Feature Delivery Line');
    expect(container.textContent).toContain('4 stations · 2 tasks · 1 completed · 1 failed');

    const buttons = [...container.querySelectorAll('button')].map((btn) => btn.textContent?.trim() ?? '');
    expect(buttons.some((label) => /configure/i.test(label))).toBe(false);
  });

  it('renders the vertical Station Track by default with parallel sub-tracks and clean outgoing routes without redundant Failed tags', async () => {
    await renderMonitor();

    const stationsTab = container.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
    expect(stationsTab?.textContent).toBe('Stations');

    const stationNodes = [...container.querySelectorAll<HTMLElement>('[data-station-id]')];
    expect(stationNodes).toHaveLength(4);
    expect(stationNodes[0]?.textContent).toContain('01');
    expect(stationNodes[0]?.textContent).toContain('Architecture Plan');
    expect(stationNodes[0]?.textContent).toContain('Architect');
    expect(stationNodes[0]?.textContent).toContain('Parallel Implementation');
    expect(stationNodes[0]?.textContent).not.toContain('Failed');

    expect(stationNodes[1]?.textContent).toContain('02');
    expect(stationNodes[1]?.textContent).toContain('Parallel Implementation');
    expect(stationNodes[1]?.textContent).toContain('Backend Track');
    expect(stationNodes[1]?.textContent).toContain('Backend Engineer');
    expect(stationNodes[1]?.textContent).toContain('Frontend Track');
    expect(stationNodes[1]?.textContent).toContain('Frontend Engineer');
    expect(stationNodes[1]?.textContent).toContain('Security & QA Sub-Line Gate');

    expect(stationNodes[2]?.textContent).toContain('03');
    expect(stationNodes[2]?.textContent).toContain('Quality Gate');
    expect(stationNodes[2]?.textContent).toContain('Release Summary');

    expect(stationNodes[3]?.textContent).toContain('04');
    expect(stationNodes[3]?.textContent).toContain('Completed');
    expect(stationNodes[3]?.textContent).not.toContain('Failed');

    // Clicking + New task while on Stations switches to Tasks and opens the inline form
    const stationsNewTaskBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /new task/i.test(btn.textContent ?? ''));
    expect(stationsNewTaskBtn).toBeDefined();
    await act(async () => stationsNewTaskBtn!.click());
    expect(container.querySelector('[data-testid="mock-task-create-form"]')).not.toBeNull();
  });

  it('switches to the Tasks tab via click or arrow keys, filters by status, supports creating a new task, and opens task details on click', async () => {
    const selected: Array<{ taskId: string; card: StepExecutionCardData }> = [];
    await renderMonitor((taskId, card) => selected.push({ taskId, card }));

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(2);
    const [stationsTab, tasksTab] = tabs;
    expect(tasksTab?.textContent).toBe('Tasks');

    // Keyboard navigation switches from Stations to Tasks
    await act(async () => {
      stationsTab!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(tasksTab?.getAttribute('aria-selected')).toBe('true');

    const tasksPanel = container.querySelector<HTMLElement>(`[role="tabpanel"][aria-labelledby="${tasksTab!.id}"]`);
    expect(tasksPanel?.hidden).toBe(false);
    expect(tasksPanel?.textContent).toContain('Ship terminal process inspector');
    expect(tasksPanel?.textContent).toContain('t_555555');
    expect(tasksPanel?.textContent).toContain('Migrate legacy auth cookies');
    expect(tasksPanel?.textContent).toContain('t_666666');

    // Filter to Failed tasks only
    const failedFilterBtn = [...tasksPanel!.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.startsWith('Failed'));
    expect(failedFilterBtn).toBeDefined();
    await act(async () => failedFilterBtn!.click());
    expect(tasksPanel?.textContent).toContain('Migrate legacy auth cookies');
    expect(tasksPanel?.textContent).not.toContain('Ship terminal process inspector');

    // Filter to Running (empty state)
    const runningFilterBtn = [...tasksPanel!.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.startsWith('Running'));
    await act(async () => runningFilterBtn!.click());
    expect(tasksPanel?.textContent).toContain('No tasks recorded for this filter.');

    // New task button opens inline create form and selects the created task on submit
    const newTaskBtn = [...tasksPanel!.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /new task/i.test(btn.textContent ?? ''));
    expect(newTaskBtn).toBeDefined();
    await act(async () => newTaskBtn!.click());
    expect(tasksPanel?.querySelector('[data-testid="mock-task-create-form"]')).not.toBeNull();
    await act(async () => tasksPanel?.querySelector<HTMLButtonElement>('[data-testid="mock-task-create-form"] button')?.click());
    expect(selected).toHaveLength(1);
    expect(selected[0]?.taskId).toBe('777777-eeee-ffff');

    // Switch back to All and click a task row
    const allFilterBtn = [...tasksPanel!.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.startsWith('All'));
    await act(async () => allFilterBtn!.click());
    const completedRow = [...tasksPanel!.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      btn.textContent?.includes('Ship terminal process inspector'),
    );
    expect(completedRow).toBeDefined();
    await act(async () => completedRow!.click());

    expect(selected).toHaveLength(2);
    expect(selected[1]?.taskId).toBe('555555-aaaa-bbbb');
    expect(selected[1]?.card.shortId).toBe('t_555555');
  });
});
