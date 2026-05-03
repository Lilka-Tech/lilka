import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import {
  buildColumns,
  pickTaskColumnStepId,
  type StepExecutionRecord,
  type StepExecutionStatus,
  type TaskLike,
  type TaskStatus,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';

/**
 * Property 9: Task is placed in the correct column based on execution state
 *
 * **Validates: Requirements 8.2**
 *
 * For any task and any set of steps, the task must appear in the column
 * corresponding to the step where it is currently executing (or the last
 * step with a recorded execution, or the first step if no execution exists).
 *
 * The placement logic (pickTaskColumnStepId) follows this priority:
 * 1. task.stepId if set and present in steps
 * 2. Last failed step execution
 * 3. Last running step execution
 * 4. Last step execution (any status)
 * 5. Last completed step (from completedStepIds)
 * 6. Last step if task is completed
 * 7. First step (fallback)
 */

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const TASK_STATUSES: TaskStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];
const STEP_EXEC_STATUSES: StepExecutionStatus[] = ['running', 'completed', 'failed', 'skipped'];

function stepArb(order: number): fc.Arbitrary<StepResponse> {
  return fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 30 }),
    order: fc.constant(order),
    agentId: fc.constant(null),
    agencyId: fc.constant(undefined),
    description: fc.constant(null),
    numberOfReexecutions: fc.constant(null),
    subAgencyId: fc.constant(null),
    parentId: fc.constant(null),
    isQualityGate: fc.constant(false),
    returnToStepId: fc.constant(null),
    maxRetries: fc.constant(undefined),
    parallelChildren: fc.constant(undefined),
  }) as fc.Arbitrary<StepResponse>;
}

/** Generate a sorted list of 1-6 steps with unique orders. */
const stepsArb: fc.Arbitrary<StepResponse[]> = fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: 1, maxLength: 6 }).chain((orders) => {
  const sorted = [...orders].sort((a, b) => a - b);
  return fc.tuple(...sorted.map((order) => stepArb(order))).map((steps) => steps.sort((a, b) => a.order - b.order));
});

/** Generate a step execution record targeting a specific stepId. */
function stepExecutionArb(stepId: string, status?: StepExecutionStatus): fc.Arbitrary<StepExecutionRecord> {
  return fc.record({
    stepId: fc.constant(stepId),
    stepName: fc.string({ minLength: 1, maxLength: 20 }),
    parentStepId: fc.constant(null),
    agentId: fc.constant(null),
    agentName: fc.constant(null),
    agentVersionId: fc.constant(null),
    agentVersionLabel: fc.constant(null),
    input: fc.string({ minLength: 0, maxLength: 30 }),
    output: fc.constant(null),
    status: status ? fc.constant(status) : fc.constantFrom(...STEP_EXEC_STATUSES),
    attempt: fc.integer({ min: 1, max: 3 }),
    startedAt: fc.constant(new Date().toISOString()),
    completedAt: fc.constant(undefined),
    validation: fc.constant(undefined),
  }) as fc.Arbitrary<StepExecutionRecord>;
}

/** Generate a basic task with no stepId, no executions, no completedStepIds. */
function bareTaskArb(status?: TaskStatus): fc.Arbitrary<TaskLike> {
  return fc.record({
    id: fc.uuid(),
    status: status ? fc.constant(status) : fc.constantFrom(...TASK_STATUSES),
    input: fc.oneof(fc.constant(null), fc.string({ minLength: 1, maxLength: 40 })),
    stepId: fc.constant(null),
    completedStepIds: fc.constant(null),
    stepExecutions: fc.constant(null),
    agentVersions: fc.constant(null),
    agencyVersionId: fc.constant(null),
    agencyVersionLabel: fc.constant(null),
    createdAt: fc.integer({ min: 1704067200000, max: 1767225600000 }).map((ms) => new Date(ms).toISOString()),
  }) as fc.Arbitrary<TaskLike>;
}

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 9: Task is placed in the correct column based on execution state', () => {
  it('task with stepId set is placed in that step column', () => {
    fc.assert(
      fc.property(stepsArb, (steps) => {
        // Pick a random step index to assign as stepId
        return fc.assert(
          fc.property(fc.integer({ min: 0, max: steps.length - 1 }), bareTaskArb(), (stepIndex, baseTask) => {
            const targetStep = steps[stepIndex];
            const task: TaskLike = { ...baseTask, stepId: targetStep.id };

            const columnStepId = pickTaskColumnStepId(task, steps);
            expect(columnStepId).toBe(targetStep.id);
          }),
          { numRuns: 20 },
        );
      }),
      { numRuns: 100 },
    );
  });

  it('task with step executions is placed in the column of the last relevant execution', () => {
    fc.assert(
      fc.property(
        stepsArb.filter((s) => s.length >= 2),
        (steps) => {
          // Generate 1-3 step executions targeting random steps
          return fc.assert(
            fc.property(
              fc.array(
                fc.integer({ min: 0, max: steps.length - 1 }).chain((idx) => stepExecutionArb(steps[idx].id)),
                { minLength: 1, maxLength: 3 },
              ),
              bareTaskArb(),
              (executions, baseTask) => {
                const task: TaskLike = {
                  ...baseTask,
                  stepId: null,
                  stepExecutions: executions,
                  completedStepIds: null,
                  status: 'running',
                };

                const columnStepId = pickTaskColumnStepId(task, steps);

                // The function should return a valid step id
                expect(columnStepId).not.toBeNull();
                expect(steps.some((s) => s.id === columnStepId)).toBe(true);

                // Verify it follows the priority: last failed > last running > last any
                const stepIds = new Set(steps.map((s) => s.id));
                const lastFailed = [...executions].reverse().find((r) => r.status === 'failed' && stepIds.has(r.stepId));
                if (lastFailed) {
                  expect(columnStepId).toBe(lastFailed.stepId);
                  return;
                }
                const lastRunning = [...executions].reverse().find((r) => r.status === 'running' && stepIds.has(r.stepId));
                if (lastRunning) {
                  expect(columnStepId).toBe(lastRunning.stepId);
                  return;
                }
                // Fallback: last execution with a valid stepId
                const lastValid = [...executions].reverse().find((r) => stepIds.has(r.stepId));
                if (lastValid) {
                  expect(columnStepId).toBe(lastValid.stepId);
                }
              },
            ),
            { numRuns: 20 },
          );
        },
      ),
      { numRuns: 100 },
    );
  });

  it('task with no executions and no stepId is placed in the first step column', () => {
    fc.assert(
      fc.property(
        stepsArb,
        bareTaskArb().map((t) => ({
          ...t,
          stepId: null,
          stepExecutions: null,
          completedStepIds: null,
          status: 'pending' as TaskStatus,
        })),
        (steps, task) => {
          const columnStepId = pickTaskColumnStepId(task, steps);
          expect(columnStepId).toBe(steps[0].id);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('completed task with no executions is placed in the last step column', () => {
    fc.assert(
      fc.property(
        stepsArb,
        bareTaskArb('completed').map((t) => ({
          ...t,
          stepId: null,
          stepExecutions: null,
          completedStepIds: null,
        })),
        (steps, task) => {
          const columnStepId = pickTaskColumnStepId(task, steps);
          expect(columnStepId).toBe(steps[steps.length - 1].id);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('every task is placed in exactly one column via buildColumns', () => {
    fc.assert(
      fc.property(stepsArb, fc.array(bareTaskArb(), { minLength: 0, maxLength: 8 }), (steps, baseTasks) => {
        // Assign each task a random stepId from the available steps
        const tasks: TaskLike[] = baseTasks.map((t, i) => ({
          ...t,
          stepId: steps[i % steps.length].id,
        }));

        const agentMap = new Map<string, AgentResponse>();
        const columns = buildColumns(tasks, steps, agentMap, 'Test Agency');

        // Total executions across all columns should equal total tasks
        const totalExecutions = columns.reduce((sum, col) => sum + col.executions.length, 0);
        expect(totalExecutions).toBe(tasks.length);

        // Each task ID should appear exactly once across all columns
        const allTaskIds = columns.flatMap((col) => col.executions.map((e) => e.taskId));
        const uniqueTaskIds = new Set(allTaskIds);
        expect(uniqueTaskIds.size).toBe(tasks.length);
      }),
      { numRuns: 100 },
    );
  });

  it('returns null when steps array is empty', () => {
    fc.assert(
      fc.property(bareTaskArb(), (task) => {
        const columnStepId = pickTaskColumnStepId(task, []);
        expect(columnStepId).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('task with completedStepIds is placed in the last completed step column', () => {
    fc.assert(
      fc.property(
        stepsArb.filter((s) => s.length >= 2),
        (steps) => {
          return fc.assert(
            fc.property(fc.integer({ min: 1, max: steps.length }), bareTaskArb(), (numCompleted, baseTask) => {
              // Mark the first N steps as completed
              const completedStepIds = steps.slice(0, numCompleted).map((s) => s.id);
              const task: TaskLike = {
                ...baseTask,
                stepId: null,
                stepExecutions: null,
                completedStepIds,
                status: 'running',
              };

              const columnStepId = pickTaskColumnStepId(task, steps);

              // Should be placed in the last completed step (highest order among completed)
              // The function iterates from the end of steps array, so it finds the last step that is completed
              const expectedStepId = [...steps].reverse().find((s) => completedStepIds.includes(s.id))?.id ?? null;
              expect(columnStepId).toBe(expectedStepId);
            }),
            { numRuns: 20 },
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});
