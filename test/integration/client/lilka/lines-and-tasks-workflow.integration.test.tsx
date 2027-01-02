import { describe, expect, it } from 'bun:test';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { AuthProvider } from '@/client/lilka/contexts/AuthContext';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { LineStationsEditor } from '@/client/lilka/features/console/views/AgenciesView/LineStationsEditor';
import { ActiveProjectProvider } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { HarnessTasksContent } from '@/client/lilka/features/projects/harness/sections/HarnessTasksContent';
import { AgencyTasksPanel } from '@/client/lilka/features/projects/views/AgencyTasksPanel';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { LineExecutionView } from '@/client/lilka/features/task-workflow/components/LineExecution/LineExecutionView';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../harnesses/client-dom.harness';

const PROJECT_ID = 'proj-lines-1';
const LINE_DEPLOY_ID = 'line-deploy-1';
const LINE_AUDIT_ID = 'line-audit-2';
const NOW = '2026-12-16T12:00:00.000Z';

function makeProject() {
  return {
    id: PROJECT_ID,
    name: 'Checkout Platform',
    emoji: null,
    description: null,
    localFolderPath: '/workspace/checkout',
    workspaceKind: 'single_repository' as const,
    gitRepositories: ['/workspace/checkout'],
    harnessRepositoryPath: null,
    orphanedHarnessPath: null,
    harnessAdoptionStatus: 'adopted' as const,
    harnessSharingEnabled: true,
    harnessDiscovery: null,
    recordingsTtlDays: null,
    systemOneSettings: null,
    ownerId: null,
    remoteId: null,
    gitOrigins: [],
    linkedAgentIds: ['agent-plan', 'agent-qa'],
    linkedAgencyIds: [LINE_DEPLOY_ID, LINE_AUDIT_ID],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeStep(overrides: Partial<StepResponse> & { id: string; name: string }): StepResponse {
  return {
    agencyId: LINE_DEPLOY_ID,
    description: '',
    agentId: 'agent-plan',
    subAgencyId: null,
    parentId: null,
    stepKind: 'standard',
    allowedNextStepIds: [],
    maxRetries: 1,
    numberOfReexecutions: 0,
    orderIndex: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as unknown as StepResponse;
}

function makeTask(overrides: Partial<TaskLike> & { id: string }): TaskLike {
  return {
    type: TaskType.AGENCY,
    agencyId: LINE_DEPLOY_ID,
    projectId: PROJECT_ID,
    status: 'completed',
    input: 'Ship checkout v3',
    output: null,
    stepId: 'step-plan',
    createdAt: NOW,
    updatedAt: NOW,
    stepExecutions: [],
    ...overrides,
  } as unknown as TaskLike;
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="route-probe">{`${pathname}${search}`}</output>;
}

function KanbanStatusControlHarness({ agencyId }: { agencyId: string }) {
  const kanban = useAgencyKanban(agencyId, { projectId: PROJECT_ID, subscribeToVisibleTasks: false });
  return (
    <section aria-label="Kanban control probe">
      <div data-testid="kanban-metrics">
        running:{kanban.running}|done:{kanban.done}|errored:{kanban.errored}
      </div>
      <ul>
        {kanban.tasks.map((task) => (
          <li key={task.id} data-task-row={task.id}>
            <span>{task.input}</span>
            <span data-task-status={task.id}>{task.status}</span>
            <button type="button" data-action={`cancel-${task.id}`} onClick={() => kanban.cancelTask(task.id)}>
              Cancel {task.id}
            </button>
            <button type="button" data-action={`retry-${task.id}`} onClick={() => kanban.retryTask(task.id)}>
              Retry {task.id}
            </button>
            <button type="button" data-action={`delete-${task.id}`} onClick={() => void kanban.deleteTask(task.id)}>
              Delete {task.id}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

describe('Lines & Stations and task workflow integration', () => {
  useClientDom();

  it('lists Lines and tasks in AgencyTasksPanel, filters via search, creates a task with QueryClient refresh, and selects it', async () => {
    const tasksStore: TaskLike[] = [
      makeTask({ id: 'task-1001', agencyId: LINE_DEPLOY_ID, status: 'completed', input: 'Deploy staging build' }),
      makeTask({ id: 'task-2002', agencyId: LINE_AUDIT_ID, status: 'running', input: 'Audit webhook signature check' }),
    ];

    const handlers: TrpcHandlerMap = {
      'projectRouter.queryProjectById': () => makeProject(),
      'projectRouter.getProjectSyncState': () => ({ remoteId: null, syncEnabled: false }),
      'agentRouter.queryAgentsByIds': () => [
        { id: 'agent-plan', name: 'Planner', description: null, type: 'standard', acpProvider: null, executionSequence: null, model: null },
        { id: 'agent-qa', name: 'QA Reviewer', description: null, type: 'standard', acpProvider: null, executionSequence: null, model: null },
      ],
      'agentRouter.queryAgents': () => [
        { id: 'agent-plan', name: 'Planner', type: 'standard' },
        { id: 'agent-qa', name: 'QA Reviewer', type: 'standard' },
      ],
      'lineRouter.queryLinesByIds': () => [
        { id: LINE_DEPLOY_ID, name: 'Deploy Line', description: 'Staged release pipeline', steps: [] },
        { id: LINE_AUDIT_ID, name: 'Security Audit Line', description: 'Security review', steps: [] },
      ],
      'lineRouter.queryLineById': (input: { id: string }) => ({
        id: input.id,
        name: input.id === LINE_DEPLOY_ID ? 'Deploy Line' : 'Security Audit Line',
        entryStepId: 'step-plan',
        cloudEnabled: false,
      }),
      'stationRouter.queryStationsByLine': (agencyId: string) =>
        agencyId === LINE_DEPLOY_ID
          ? [
              makeStep({ id: 'step-plan', name: 'Plan', agentId: 'agent-plan', allowedNextStepIds: ['step-qa'] }),
              makeStep({ id: 'step-qa', name: 'Verify', agentId: 'agent-qa', allowedNextStepIds: [] }),
            ]
          : [],
      'taskRouter.queryTasks': (input: { projectId?: string; agencyId?: string }) =>
        tasksStore.filter((t) => (!input.projectId || t.projectId === input.projectId) && (!input.agencyId || t.agencyId === input.agencyId)),
      'taskRouter.queryTasksByAgencyMetadata': (input: { agencyId: string }) => tasksStore.filter((t) => t.agencyId === input.agencyId),
      'taskRouter.createTask': (input: { agencyId: string; projectId?: string; input?: string; autoStart?: boolean }) => {
        const created = makeTask({
          id: `task-created-${tasksStore.length + 1}`,
          agencyId: input.agencyId,
          projectId: input.projectId ?? PROJECT_ID,
          status: input.autoStart ? 'running' : 'pending',
          input: input.input ?? '',
        });
        tasksStore.unshift(created);
        return created;
      },
    };

    const view = await renderWithProviders(
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route
              path="/projects/:projectId/work"
              element={
                <ActiveProjectProvider>
                  <LocationProbe />
                  <AgencyTasksPanel />
                </ActiveProjectProvider>
              }
            />
          </Routes>
        </ToastProvider>
      </AuthProvider>,
      {
        route: `/projects/${PROJECT_ID}/work`,
        trpcHandlers: handlers,
        apiHandlers: {
          'billing.entitlements': () => ({ plan: 'free', canRunInCloud: false }),
        },
      },
    );

    // Both Lines render collapsed by default (clean root list matching Chat).
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Deploy Line');
      expect(view.container.textContent).toContain('Security Audit Line');
    });

    // Expanding Deploy Line's dropdown reveals its project tasks.
    const deployToggle = view.container.querySelector<HTMLButtonElement>('button[aria-label="Show tasks for Deploy Line"]');
    expect(deployToggle).not.toBeNull();
    await view.click(deployToggle!);
    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Deploy staging build');
    });

    // Search filters across lines/tasks cleanly (auto-expanding matching lines) and reports empty status.
    const searchInput = view.container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(searchInput).not.toBeNull();
    await view.type(searchInput!, 'webhook');
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-task-id="task-2002"]') !== null).toBe(true);
      expect(view.container.querySelector('[data-task-id="task-1001"]') === null).toBe(true);
    });

    await view.type(searchInput!, 'nonexistent-keyword');
    await view.waitFor(() => {
      expect(view.container.querySelector('[role="status"]') !== null).toBe(true);
    });
    await view.type(searchInput!, '');

    // Open Deploy Line -> Tasks tab -> New task via the dropdown action, enter task description, and run it.
    const newTaskBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => {
      const label = btn.getAttribute('aria-label') ?? '';
      return /new task/i.test(label) && label.includes('Deploy Line');
    });
    expect(newTaskBtn).toBeDefined();
    await view.click(newTaskBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-line-new-task-form="true"] textarea')).not.toBeNull();
    });
    const textarea = view.container.querySelector<HTMLTextAreaElement>('[data-line-new-task-form="true"] textarea')!;
    await view.type(textarea, 'Release hotfix 2.4.1');

    const runBtn = [...view.container.querySelectorAll<HTMLButtonElement>('[data-line-new-task-form="true"] button')].find((btn) =>
      /^run$/i.test(btn.textContent?.trim() ?? ''),
    );
    expect(runBtn).toBeDefined();
    await view.click(runBtn!);

    // Mutation fires, task list invalidates, and the newly created task opens in a right-panel tab without covering Chat.
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-line-tab="task:line-deploy-1:task-created-3"]')).not.toBeNull();
    });

    const createCall = view.trpcCalls.find((c) => c.path === 'taskRouter.createTask');
    expect(createCall?.type).toBe('mutation');
    expect((createCall?.input as Record<string, unknown>)?.input).toBe('Release hotfix 2.4.1');
    expect((createCall?.input as Record<string, unknown>)?.autoStart).toBe(true);
    expect(view.container.querySelector('[data-testid="route-probe"]')?.textContent).not.toContain('view=agencies');
  });

  it('handles full AgencyTaskCreateForm (manual creation + metrics) and task status mutations (cancel, retry, delete) with cache updates', async () => {
    const tasksStore: TaskLike[] = [
      makeTask({ id: 'task-run-1', status: 'running', input: 'Active migration' }),
      makeTask({ id: 'task-err-2', status: 'failed', input: 'Broken schema check' }),
      makeTask({ id: 'task-done-3', status: 'completed', input: 'Baseline smoke' }),
    ];

    const createdTasks: TaskLike[] = [];

    const handlers: TrpcHandlerMap = {
      'lineRouter.queryLineById': () => ({
        id: LINE_DEPLOY_ID,
        name: 'Deploy Line',
        entryStepId: 'step-plan',
        cloudEnabled: false,
      }),
      'stationRouter.queryStationsByLine': () => [
        makeStep({ id: 'step-plan', name: 'Plan', agentId: 'agent-plan', allowedNextStepIds: ['step-qa'] }),
        makeStep({ id: 'step-qa', name: 'QA Gate', agentId: 'agent-qa', stepKind: 'quality_gate', allowedNextStepIds: [] }),
      ],
      'agentRouter.queryAgents': () => [
        { id: 'agent-plan', name: 'Planner', type: 'standard' },
        { id: 'agent-qa', name: 'QA Reviewer', type: 'standard' },
      ],
      'taskRouter.queryTasksByAgencyMetadata': () => [...tasksStore],
      'taskRouter.createTask': (input: { title?: string | null; input?: string; autoStart?: boolean }) => {
        const next = makeTask({
          id: `task-manual-${tasksStore.length + 1}`,
          title: input.title ?? null,
          status: input.autoStart ? 'running' : 'pending',
          input: input.input ?? '',
        });
        tasksStore.unshift(next);
        return next;
      },
      'taskRouter.cancelTask': (input: { id: string }) => {
        const idx = tasksStore.findIndex((t) => t.id === input.id);
        if (idx >= 0) tasksStore[idx] = { ...tasksStore[idx]!, status: 'cancelled' };
        return tasksStore[idx];
      },
      'taskRouter.retryTask': (input: { id: string }) => {
        const idx = tasksStore.findIndex((t) => t.id === input.id);
        if (idx >= 0) tasksStore[idx] = { ...tasksStore[idx]!, status: 'running' };
        return tasksStore[idx];
      },
      'taskRouter.deleteTask': (input: { id: string }) => {
        const idx = tasksStore.findIndex((t) => t.id === input.id);
        const [removed] = idx >= 0 ? tasksStore.splice(idx, 1) : [null];
        return removed;
      },
    };

    const view = await renderWithProviders(
      <AuthProvider>
        <AgencyTaskCreateForm agencyId={LINE_DEPLOY_ID} projectId={PROJECT_ID} onCreated={(task) => createdTasks.push(task)} />
        <KanbanStatusControlHarness agencyId={LINE_DEPLOY_ID} />
      </AuthProvider>,
      {
        trpcHandlers: handlers,
        apiHandlers: {
          'billing.entitlements': () => ({ plan: 'free', canRunInCloud: false }),
        },
      },
    );

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="kanban-metrics"]')?.textContent).toBe('running:1|done:1|errored:1');
    });

    // Create a queued manual task (autoStart: false) with explicit title.
    const titleInput = view.container.querySelector<HTMLInputElement>('input[type="text"]');
    expect(titleInput).not.toBeNull();
    await view.type(titleInput!, 'Nightly DB backup');
    const textarea = view.container.querySelector<HTMLTextAreaElement>('textarea');
    await view.type(textarea!, 'Queued database backup');
    const createManualBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => /create task/i.test(btn.textContent ?? ''));
    expect(createManualBtn).toBeDefined();
    await view.click(createManualBtn!);

    await view.waitFor(() => {
      expect(createdTasks).toHaveLength(1);
      expect(createdTasks[0]?.status).toBe('pending');
      expect(createdTasks[0]?.title).toBe('Nightly DB backup');
      expect(view.container.textContent).toContain('Queued database backup');
    });

    // Cancel running task -> status updates to cancelled and running count drops to 0.
    await view.click('button[data-action="cancel-task-run-1"]');
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-task-status="task-run-1"]')?.textContent).toBe('cancelled');
    });

    // Retry failed task -> status updates to running and errored count drops to 0.
    await view.click('button[data-action="retry-task-err-2"]');
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-task-status="task-err-2"]')?.textContent).toBe('running');
      expect(view.container.querySelector('[data-testid="kanban-metrics"]')?.textContent).toBe('running:1|done:1|errored:0');
    });

    // Delete completed task -> removed from rendered task list.
    await view.click('button[data-action="delete-task-done-3"]');
    await view.waitFor(() => {
      expect(view.container.querySelector('[data-task-row="task-done-3"]') === null).toBe(true);
    });
  });

  it('renders LineExecutionView with stations, handoffs, return loop pass, expand/collapse all toggle, and final deliverable output', async () => {
    const task = makeTask({
      id: 'task-exec-1',
      status: 'completed',
      input: 'Implement billing webhook idempotency',
      output: 'Idempotency keys implemented and verified across all webhook handlers.',
      attachments: [{ path: '/workspace/checkout/docs/webhook-spec.md', mimeType: 'text/markdown' }],
    });

    const stationDefinitions = [
      { id: 'st-implement', name: 'Implement', agentName: 'Backend Engineer', allowedNextStepIds: ['st-review'] },
      { id: 'st-review', name: 'Review', agentName: 'QA Reviewer', stepKind: 'quality_gate', allowedNextStepIds: ['st-implement'] },
    ];

    const records: StepExecutionRecord[] = [
      {
        id: 'rec-1',
        stepId: 'st-implement',
        stepName: 'Implement',
        agentName: 'Backend Engineer',
        attempt: 1,
        status: 'completed',
        output: 'Added idempotency key table and guard.',
        startedAt: '2026-12-16T12:00:00.000Z',
        completedAt: '2026-12-16T12:00:12.000Z',
      },
      {
        id: 'rec-2',
        stepId: 'st-review',
        stepName: 'Review',
        agentName: 'QA Reviewer',
        attempt: 1,
        status: 'completed',
        output: 'Missing duplicate replay test — returning to Implement.',
        startedAt: '2026-12-16T12:00:13.000Z',
        completedAt: '2026-12-16T12:00:20.000Z',
      },
      {
        id: 'rec-3',
        stepId: 'st-implement',
        stepName: 'Implement',
        agentName: 'Backend Engineer',
        attempt: 2,
        status: 'completed',
        output: 'Added duplicate webhook replay test and verified green.',
        startedAt: '2026-12-16T12:00:21.000Z',
        completedAt: '2026-12-16T12:00:30.000Z',
      },
    ];

    const messages: TaskExecutionMessageLike[] = [
      {
        id: 'm-1',
        role: 'assistant',
        stepId: 'st-implement',
        attempt: 1,
        content: 'Added idempotency key table and guard.',
        toolCalls: [
          {
            id: 'tc-handoff-1',
            name: 'send_task',
            input: JSON.stringify({ nextStepId: 'st-review', message: 'Please verify idempotency migration.' }),
            output: JSON.stringify({ routedTo: 'st-review', targetStepName: 'Review' }),
          },
        ],
        createdAt: '2026-12-16T12:00:11.000Z',
      },
      {
        id: 'm-2',
        role: 'assistant',
        stepId: 'st-review',
        attempt: 1,
        content: 'Missing duplicate replay test — returning to Implement.',
        toolCalls: [
          {
            id: 'tc-handoff-2',
            name: 'send_task',
            input: JSON.stringify({ nextStepId: 'st-implement', message: 'Add replay integration test.' }),
            output: JSON.stringify({ routedTo: 'st-implement', targetStepName: 'Implement' }),
          },
        ],
        createdAt: '2026-12-16T12:00:19.000Z',
      },
      {
        id: 'm-3',
        role: 'assistant',
        stepId: 'st-implement',
        attempt: 2,
        content: 'Added duplicate webhook replay test and verified green.',
        createdAt: '2026-12-16T12:00:29.000Z',
      },
    ];

    const view = await renderWithProviders(
      <LineExecutionView task={task} records={records} messages={messages} stationDefinitions={stationDefinitions} entryStepId="st-implement" />,
    );

    // Progress strip displays passes, return count, and station pills.
    const progressNav = view.container.querySelector('nav');
    expect(progressNav).not.toBeNull();
    expect(progressNav?.textContent).toContain('3 passagens');
    expect(progressNav?.textContent).toContain('1 retorno');
    expect(progressNav?.textContent).toContain('Implement');
    expect(progressNav?.textContent).toContain('Review');

    // Original input card + attachment filename + final output card render.
    expect(view.container.textContent).toContain('Implement billing webhook idempotency');
    expect(view.container.textContent).toContain('webhook-spec.md');
    const outputCard = view.container.querySelector('[data-testid="line-task-output"]');
    expect(outputCard?.textContent).toContain('Idempotency keys implemented and verified across all webhook handlers.');

    // Station visits start expanded (3 <= 6) and toggle cleanly with the global expand/collapse button.
    const stationBlocks = [...view.container.querySelectorAll<HTMLElement>('[data-station-visit]')];
    expect(stationBlocks).toHaveLength(3);
    expect(stationBlocks.every((block) => block.querySelector('button')?.getAttribute('aria-expanded') === 'true')).toBe(true);

    const collapseAllBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) => btn.textContent?.includes('Recolher todas'));
    expect(collapseAllBtn).toBeDefined();
    await view.click(collapseAllBtn!);

    expect(stationBlocks.every((block) => block.querySelector('button')?.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(view.container.textContent).toContain('Expandir todas');
  });

  it('navigates from HarnessTasksContent to a selected Line task and edits Stations in LineStationsEditor', async () => {
    const view = await renderWithProviders(
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route
              path="/projects/:projectId/harness/resources/tasks"
              element={
                <ActiveProjectProvider>
                  <LocationProbe />
                  <HarnessTasksContent />
                </ActiveProjectProvider>
              }
            />
            <Route path="/projects/:projectId/work" element={<LocationProbe />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>,
      {
        route: `/projects/${PROJECT_ID}/harness/resources/tasks`,
        trpcHandlers: {
          'projectRouter.queryProjectById': () => makeProject(),
          'projectRouter.getProjectSyncState': () => ({ remoteId: null, syncEnabled: false }),
          'agentRouter.queryAgentsByIds': () => [],
          'lineRouter.queryLinesByIds': () => [{ id: LINE_DEPLOY_ID, name: 'Deploy Line', description: null, steps: [] }],
          'taskRouter.queryTasks': () => [makeTask({ id: 'task-hist-9', agencyId: LINE_DEPLOY_ID, status: 'completed', input: 'Verify nightly deploy' })],
        },
      },
    );

    await view.waitFor(() => {
      expect(view.container.textContent).toContain('Verify nightly deploy');
      expect(view.container.textContent).toContain('Deploy Line');
    });

    const taskBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Verify nightly deploy'));
    expect(taskBtn).toBeDefined();
    await view.click(taskBtn!);

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="route-probe"]')?.textContent).toBe(
        `/projects/${PROJECT_ID}/work?view=agencies&agency=${LINE_DEPLOY_ID}&task=task-hist-9`,
      );
    });

    // Mount real LineStationsEditor to verify station ordering, selection, and add action.
    const addedCalls: number[] = [];
    const selectedStepIds: string[] = [];
    const steps = [
      makeStep({ id: 'st-1', name: 'Draft Plan', agentId: 'agent-plan', allowedNextStepIds: ['st-2'], orderIndex: 0 }),
      makeStep({ id: 'st-2', name: 'Quality Check', agentId: 'agent-qa', stepKind: 'quality_gate', allowedNextStepIds: [], orderIndex: 1 }),
    ];
    const agents = [
      { id: 'agent-plan', name: 'Planner' },
      { id: 'agent-qa', name: 'QA Reviewer' },
    ] as unknown as AgentResponse[];

    await view.rerender(
      <LineStationsEditor
        steps={steps}
        agents={agents}
        agencies={[]}
        activeStepId="st-1"
        entryStepId="st-1"
        invalidAggregatorStepIds={new Set()}
        onStepClick={(stepId) => selectedStepIds.push(stepId)}
        onAddStep={() => addedCalls.push(1)}
        onUpdateStep={() => {}}
        onDeleteStep={() => {}}
        onSetEntryStep={() => {}}
        onConnect={() => {}}
        onDisconnect={() => {}}
      />,
    );

    expect(view.container.textContent).toContain('Draft Plan');
    expect(view.container.textContent).toContain('Quality Check');
    expect(view.container.textContent).toContain('Quality Gate');

    const addStationBtn = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      /add station|nova station|adicionar/i.test(btn.textContent ?? ''),
    );
    expect(addStationBtn).toBeDefined();
    await view.click(addStationBtn!);
    expect(addedCalls).toHaveLength(1);
  });
});
