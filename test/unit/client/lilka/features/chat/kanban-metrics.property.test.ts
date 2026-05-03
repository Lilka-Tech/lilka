import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { computeMetrics, type TaskLike, type TaskStatus } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';

/**
 * Property 6: Metrics count correctly by status
 *
 * **Validates: Requirements 3.6**
 *
 * For any set of tasks with an arbitrary distribution of statuses
 * (pending, running, completed, failed, cancelled), the metrics bar
 * must report:
 *   running  = count of tasks with status "running"
 *   done     = count of tasks with status "completed"
 *   errored  = count of tasks with status "failed"
 */

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const TASK_STATUSES: TaskStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];

const taskStatusArb: fc.Arbitrary<TaskStatus> = fc.constantFrom(...TASK_STATUSES);

/** Generates a minimal TaskLike with an arbitrary status. */
function taskWithStatusArb(): fc.Arbitrary<TaskLike> {
  return fc.record({
    id: fc.uuid(),
    status: taskStatusArb,
    input: fc.oneof(fc.string({ minLength: 0, maxLength: 60 }), fc.constant(null as string | null)),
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

/** Generates a list of tasks (0 to 50) with arbitrary status distribution. */
const tasksArb: fc.Arbitrary<TaskLike[]> = fc.array(taskWithStatusArb(), { minLength: 0, maxLength: 50 });

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 6: Metrics count correctly by status', () => {
  it('running equals the count of tasks with status "running"', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const metrics = computeMetrics(tasks);
        const expectedRunning = tasks.filter((t) => t.status === 'running').length;

        expect(metrics.running).toBe(expectedRunning);
      }),
      { numRuns: 100 },
    );
  });

  it('done equals the count of tasks with status "completed"', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const metrics = computeMetrics(tasks);
        const expectedDone = tasks.filter((t) => t.status === 'completed').length;

        expect(metrics.done).toBe(expectedDone);
      }),
      { numRuns: 100 },
    );
  });

  it('errored equals the count of tasks with status "failed"', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const metrics = computeMetrics(tasks);
        const expectedErrored = tasks.filter((t) => t.status === 'failed').length;

        expect(metrics.errored).toBe(expectedErrored);
      }),
      { numRuns: 100 },
    );
  });

  it('metrics sum does not exceed total task count (pending and cancelled are excluded)', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const metrics = computeMetrics(tasks);

        expect(metrics.running + metrics.done + metrics.errored).toBeLessThanOrEqual(tasks.length);
      }),
      { numRuns: 100 },
    );
  });

  it('metrics are all zero for an empty task list', () => {
    const metrics = computeMetrics([]);

    expect(metrics.running).toBe(0);
    expect(metrics.done).toBe(0);
    expect(metrics.errored).toBe(0);
  });
});
