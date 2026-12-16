import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import {
  buildCardForStep,
  buildColumns,
  computeMetrics,
  mapStepExecutionStatus,
  mapTaskStatus,
  pickTaskColumnStepId,
  type StepExecutionRecord,
  type StepExecutionStatus,
  type TaskLike,
  type TaskStatus,
  taskLabel,
  toShortId,
  type ValidationStatus,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';

const TASK_STATUSES: TaskStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];
const STEP_EXEC_STATUSES: StepExecutionStatus[] = ['running', 'completed', 'failed', 'skipped'];
const VALIDATION_STATUSES: ValidationStatus[] = ['pending', 'approved', 'changes_requested'];

const taskStatusArb: fc.Arbitrary<TaskStatus> = fc.constantFrom(...TASK_STATUSES);
const stepExecStatusArb: fc.Arbitrary<StepExecutionStatus> = fc.constantFrom(...STEP_EXEC_STATUSES);
const validationStatusArb: fc.Arbitrary<ValidationStatus> = fc.constantFrom(...VALIDATION_STATUSES);

function makeStepArb(options: { order?: fc.Arbitrary<number>; agentId?: fc.Arbitrary<string | null>; withKind?: boolean } = {}): fc.Arbitrary<StepResponse> {
  return fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    order: options.order ?? fc.integer({ min: 0, max: 999 }),
    ...(options.withKind ? { stepKind: fc.constantFrom('normal', 'quality_gate', 'final', 'fail') } : {}),
    agentId: options.agentId ?? fc.oneof(fc.constant(null as string | null), fc.uuid()),
    agencyId: fc.constant(undefined),
    description: fc.constant(null),
    numberOfReexecutions: fc.constant(null),
    subAgencyId: fc.constant(null),
    parentId: fc.constant(null),
    maxRetries: fc.constant(undefined),
    parallelChildren: fc.constant(undefined),
  }) as fc.Arbitrary<StepResponse>;
}

function makeAgentArb(agentId?: string): fc.Arbitrary<AgentResponse> {
  return fc.record({
    id: agentId ? fc.constant(agentId) : fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    description: fc.constant(''),
    systemPrompt: fc.constant(''),
  }) as fc.Arbitrary<AgentResponse>;
}

function bareTaskArb(status?: TaskStatus): fc.Arbitrary<TaskLike> {
  return fc.record({
    id: fc.uuid(),
    status: status ? fc.constant(status) : taskStatusArb,
    input: fc.oneof(fc.constant(null as string | null), fc.string({ minLength: 1, maxLength: 40 })),
    output: fc.constant(null as string | null),
    agencyId: fc.constant(null as string | null),
    stepId: fc.constant(null as string | null),
    completedStepIds: fc.constant(null),
    stepExecutions: fc.constant(null),
    agentVersions: fc.constant(null),
    agencyVersionId: fc.constant(null),
    agencyVersionLabel: fc.constant(null),
    createdAt: fc.integer({ min: 1704067200000, max: 1767225600000 }).map((ms) => new Date(ms).toISOString()),
  }) as fc.Arbitrary<TaskLike>;
}

function stepExecutionRecordArb(stepId: string, status?: StepExecutionStatus): fc.Arbitrary<StepExecutionRecord> {
  return fc.record({
    stepId: fc.constant(stepId),
    stepName: fc.string({ minLength: 1, maxLength: 30 }),
    parentStepId: fc.constant(null),
    agentId: fc.oneof(fc.uuid(), fc.constant(null as string | null)),
    agentName: fc.oneof(fc.string({ minLength: 1, maxLength: 20 }), fc.constant(null as string | null)),
    agentVersionId: fc.constant(null),
    agentVersionLabel: fc.constant(null),
    input: fc.string({ minLength: 0, maxLength: 60 }),
    output: fc.oneof(fc.string({ minLength: 1, maxLength: 60 }), fc.constant(null as string | null)),
    status: status ? fc.constant(status) : stepExecStatusArb,
    attempt: fc.oneof(fc.integer({ min: 1, max: 5 }), fc.constant(undefined as number | undefined)),
    startedAt: fc.constant(new Date().toISOString()),
    completedAt: fc.constant(undefined),
    validation: fc.oneof(
      fc.constant(undefined as StepExecutionRecord['validation']),
      fc.record({ status: validationStatusArb, feedback: fc.constant(undefined), updatedAt: fc.constant(undefined) }),
    ),
  }) as fc.Arbitrary<StepExecutionRecord>;
}

describe('Kanban action buttons (status gating)', () => {
  const canCancel = (mappedStatus: StatusKind) => mappedStatus === 'running' || mappedStatus === 'queued';
  const canRetry = (mappedStatus: StatusKind) => mappedStatus === 'error' || mappedStatus === 'skipped' || mappedStatus === 'cancelled';

  it('shows cancel iff running/pending, retry iff failed/cancelled, and never both', () => {
    fc.assert(
      fc.property(taskStatusArb, (status) => {
        const mapped = mapTaskStatus(status);
        const showCancel = canCancel(mapped);
        const showRetry = canRetry(mapped);

        expect(showCancel).toBe(status === 'running' || status === 'pending');
        expect(showRetry).toBe(status === 'failed' || status === 'cancelled');
        expect(showCancel && showRetry).toBe(false);
        if (status === 'completed') {
          expect(showCancel).toBe(false);
          expect(showRetry).toBe(false);
        }
        expect((showCancel ? 1 : 0) + (showRetry ? 1 : 0)).toBeLessThanOrEqual(1);
      }),
      { numRuns: 100 },
    );
  });
});

describe('Kanban presentation order', () => {
  const distinctStepsArb: fc.Arbitrary<StepResponse[]> = fc
    .uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: 0, maxLength: 15 })
    .chain((orders) => (orders.length === 0 ? fc.constant([]) : fc.tuple(...orders.map((o) => makeStepArb({ order: fc.constant(o), withKind: true })))));

  const buildSortedColumns = (steps: StepResponse[]) => {
    const sorted = [...steps].sort(compareAgencySteps);
    return buildColumns([], sorted, new Map<string, AgentResponse>(), 'Test Agency').map((col) => ({ stepId: col.stepId }));
  };

  it('orders normal/quality_gate before final then fail, preserves all steps, is idempotent, and does not mutate input', () => {
    fc.assert(
      fc.property(distinctStepsArb, (steps) => {
        const originalIds = steps.map((s) => s.id);
        const columns = buildSortedColumns(steps);

        expect(columns).toHaveLength(steps.length);
        expect(new Set(columns.map((c) => c.stepId))).toEqual(new Set(originalIds));
        expect(steps.map((s) => s.id)).toEqual(originalIds);

        const rank = { normal: 0, quality_gate: 0, final: 1, fail: 2 };
        for (let i = 0; i < columns.length - 1; i++) {
          const left = steps.find((s) => s.id === columns[i]!.stepId)!;
          const right = steps.find((s) => s.id === columns[i + 1]!.stepId)!;
          expect(rank[left.stepKind!]).toBeLessThanOrEqual(rank[right.stepKind!]);
          if (rank[left.stepKind!] === rank[right.stepKind!]) {
            expect(left.id.localeCompare(right.id)).toBeLessThan(0);
          }
        }

        const reordered = columns.map((col) => steps.find((s) => s.id === col.stepId)!);
        expect(buildSortedColumns(reordered).map((c) => c.stepId)).toEqual(columns.map((c) => c.stepId));
      }),
      { numRuns: 100 },
    );
  });

  it('handles empty and single-step lists cleanly', () => {
    expect(buildSortedColumns([])).toHaveLength(0);
    fc.assert(
      fc.property(makeStepArb({ withKind: true }), (step) => {
        const columns = buildSortedColumns([step]);
        expect(columns).toHaveLength(1);
        expect(columns[0]?.stepId).toBe(step.id);
      }),
      { numRuns: 50 },
    );
  });
});

describe('Kanban column header metadata and counts', () => {
  const headerScenarioArb = fc.integer({ min: 1, max: 5 }).chain((numSteps) =>
    fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: numSteps, maxLength: numSteps }).chain((orders) =>
      fc.tuple(
        ...orders.map((order) =>
          fc.boolean().chain((hasAgent) =>
            (hasAgent ? fc.uuid() : fc.constant(null as string | null)).chain((aid) =>
              makeStepArb({ order: fc.constant(order), agentId: fc.constant(aid) }).chain((step) =>
                (aid ? makeAgentArb(aid) : fc.constant(null as AgentResponse | null)).chain((agent) =>
                  fc
                    .array(
                      bareTaskArb().map((t) => ({ ...t, stepId: step.id })),
                      { minLength: 0, maxLength: 4 },
                    )
                    .map((tasks) => ({ step, agent, tasks })),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );

  it('matches step name, agent name, and per-column execution counts with exact task conservation', () => {
    fc.assert(
      fc.property(headerScenarioArb, (entries) => {
        const steps = entries.map((e) => e.step);
        const allTasks = entries.flatMap((e) => e.tasks);
        const agentMap = new Map<string, AgentResponse>();
        for (const entry of entries) {
          if (entry.agent) agentMap.set(entry.agent.id, entry.agent);
        }

        const sorted = [...steps].sort((a, b) => a.order - b.order);
        const columns = buildColumns(allTasks, sorted, agentMap, 'Test Agency');

        for (const col of columns) {
          const step = steps.find((s) => s.id === col.stepId)!;
          expect(col.stepName).toBe(step.name);
          expect(col.agentName).toBe(step.agentId ? (agentMap.get(step.agentId)?.name ?? null) : null);
          const expectedCount = allTasks.filter((task) => pickTaskColumnStepId(task, sorted) === col.stepId).length;
          expect(col.executions).toHaveLength(expectedCount);
        }

        const allTaskIds = columns.flatMap((col) => col.executions.map((e) => e.taskId));
        expect(allTaskIds).toHaveLength(allTasks.length);
        expect(new Set(allTaskIds).size).toBe(allTasks.length);

        const emptyCols = buildColumns([], sorted, agentMap, 'Test Agency');
        for (const col of emptyCols) expect(col.executions).toHaveLength(0);
      }),
      { numRuns: 100 },
    );
  });
});

describe('Kanban metrics counts', () => {
  const tasksArb = fc.array(bareTaskArb(), { minLength: 0, maxLength: 50 });

  it('counts running, completed, and failed tasks accurately and excludes pending/cancelled', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const metrics = computeMetrics(tasks);
        expect(metrics.running).toBe(tasks.filter((t) => t.status === 'running').length);
        expect(metrics.done).toBe(tasks.filter((t) => t.status === 'completed').length);
        expect(metrics.errored).toBe(tasks.filter((t) => t.status === 'failed').length);
        expect(metrics.running + metrics.done + metrics.errored).toBeLessThanOrEqual(tasks.length);
      }),
      { numRuns: 100 },
    );
    expect(computeMetrics([])).toEqual({ running: 0, done: 0, errored: 0 });
  });
});

describe('Kanban task card presentation', () => {
  const cardScenarioArb = makeStepArb().chain((step) =>
    fc
      .tuple(
        fc.oneof(
          makeAgentArb().map((a) => ({ ...a, id: step.agentId ?? a.id })),
          fc.constant(undefined as AgentResponse | undefined),
        ),
        fc.string({ minLength: 1, maxLength: 30 }),
        taskStatusArb,
        fc.oneof(fc.constant(null as string | null), fc.constant(''), fc.string({ minLength: 1, maxLength: 57 }), fc.string({ minLength: 59, maxLength: 120 })),
        fc.boolean(),
        validationStatusArb,
      )
      .chain(([agent, agencyName, status, input, hasRecord, valStatus]) =>
        (hasRecord ? stepExecutionRecordArb(step.id) : fc.constant(null as StepExecutionRecord | null)).chain((record) => {
          const finalRecord = record ? { ...record, validation: { status: valStatus, feedback: undefined, updatedAt: undefined } } : null;
          return bareTaskArb(status).map((base) => ({
            task: { ...base, input, stepId: step.id, stepExecutions: finalRecord ? [finalRecord] : null } as TaskLike,
            step,
            agent,
            agencyName,
            hasRecord: !!finalRecord,
            expectedValidation: finalRecord ? valStatus : 'pending',
          }));
        }),
      ),
  );

  it('derives shortId, truncated taskLabel, status, and validationStatus consistently', () => {
    fc.assert(
      fc.property(cardScenarioArb, ({ task, step, agent, agencyName, hasRecord, expectedValidation }) => {
        const card = buildCardForStep(task, step, agent, agencyName, [step]);

        expect(card.shortId).toBe(toShortId(task.id));
        expect(card.shortId).toBe(`t_${task.id.slice(0, 6)}`);
        expect(card.shortId).toHaveLength(8);

        expect(card.taskLabel).toBe(taskLabel(task, agencyName));
        const trimmed = task.input?.trim();
        if (!trimmed) expect(card.taskLabel).toBe(agencyName);
        else if (trimmed.length > 58) expect(card.taskLabel).toBe(`${trimmed.slice(0, 55)}...`);
        else expect(card.taskLabel).toBe(trimmed);

        const record = task.stepExecutions?.find((item) => item.stepId === step.id);
        let expectedStatus = record ? mapStepExecutionStatus(record.status) : 'queued';
        const currentStepId = task.stepId ?? task.startStepId ?? null;
        if (!record && (task.status === 'failed' || task.status === 'cancelled') && currentStepId === step.id) {
          expectedStatus = task.status === 'cancelled' ? 'cancelled' : 'error';
        }
        if (task.status === 'completed' && currentStepId === step.id) expectedStatus = 'done';
        if (record?.status === 'completed' && (task.status === 'running' || task.status === 'pending')) {
          const hasLaterActivity = (task.stepExecutions ?? []).some((item) => {
            if (item.stepId === step.id) return false;
            if (item.status === 'running' || item.status === 'failed') return true;
            const itemStarted = Date.parse(item.startedAt ?? item.completedAt ?? '');
            const recordCompleted = Date.parse(record.completedAt ?? record.startedAt ?? '');
            return Number.isFinite(itemStarted) && Number.isFinite(recordCompleted) && itemStarted > recordCompleted;
          });
          if (!hasLaterActivity) expectedStatus = 'running';
        }
        expect(card.status).toBe(expectedStatus);

        expect(card.validationStatus).toBe(expectedValidation);
        if (!hasRecord) expect(card.validationStatus).toBe('pending');
      }),
      { numRuns: 100 },
    );
  });
});

describe('Kanban task column placement', () => {
  const stepsArb: fc.Arbitrary<StepResponse[]> = fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: 1, maxLength: 6 }).chain((orders) => {
    const sorted = [...orders].sort((a, b) => a - b);
    return fc
      .tuple(...sorted.map((order) => makeStepArb({ order: fc.constant(order), agentId: fc.constant(null) })))
      .map((steps) => steps.sort((a, b) => a.order - b.order));
  });

  it('places tasks by explicit stepId, stepExecutions, completedStepIds, pending fallback, or null on empty/unexecuted completed', () => {
    fc.assert(
      fc.property(stepsArb, bareTaskArb(), fc.nat(), (steps, baseTask, pickIdx) => {
        const targetStep = steps[pickIdx % steps.length]!;
        expect(pickTaskColumnStepId({ ...baseTask, stepId: targetStep.id }, steps)).toBe(targetStep.id);
        expect(pickTaskColumnStepId({ ...baseTask, stepId: null, stepExecutions: null, completedStepIds: null, status: 'pending' }, steps)).toBe(steps[0]!.id);
        expect(pickTaskColumnStepId({ ...baseTask, stepId: null, stepExecutions: null, completedStepIds: null, status: 'completed' }, steps)).toBeNull();
        expect(pickTaskColumnStepId(baseTask, [])).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('places tasks with stepExecutions or completedStepIds in valid matching columns and conserves all tasks across buildColumns', () => {
    fc.assert(
      fc.property(
        stepsArb.filter((s) => s.length >= 2),
        fc.array(bareTaskArb(), { minLength: 1, maxLength: 8 }),
        (steps, baseTasks) => {
          const execStep = steps[steps.length - 1]!;
          const execRecord: StepExecutionRecord = {
            stepId: execStep.id,
            stepName: execStep.name,
            parentStepId: null,
            agentId: null,
            agentName: null,
            agentVersionId: null,
            agentVersionLabel: null,
            input: '',
            output: null,
            status: 'running',
            attempt: 1,
            startedAt: new Date().toISOString(),
            completedAt: undefined,
            validation: undefined,
          };
          const fromExec = pickTaskColumnStepId(
            { ...baseTasks[0]!, stepId: null, stepExecutions: [execRecord], completedStepIds: null, status: 'running' },
            steps,
          );
          expect(fromExec).toBe(execStep.id);

          const completedIds = steps.slice(0, 2).map((s) => s.id);
          const fromCompleted = pickTaskColumnStepId(
            { ...baseTasks[0]!, stepId: null, stepExecutions: null, completedStepIds: completedIds, status: 'completed' },
            steps,
          );
          expect(fromCompleted).toBe(completedIds[completedIds.length - 1]!);

          const assigned = baseTasks.map((t, i) => ({ ...t, stepId: steps[i % steps.length]!.id }));
          const columns = buildColumns(assigned, steps, new Map<string, AgentResponse>(), 'Test Agency');
          const placedIds = columns.flatMap((col) => col.executions.map((e) => e.taskId));
          expect(placedIds).toHaveLength(assigned.length);
          expect(new Set(placedIds).size).toBe(assigned.length);
        },
      ),
      { numRuns: 100 },
    );
  });
});
