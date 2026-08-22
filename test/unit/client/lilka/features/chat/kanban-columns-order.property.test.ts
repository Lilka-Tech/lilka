import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { buildColumns, type TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { INTEGRATED_KANBAN_COLUMN_STEP_ID } from '@/client/lilka/features/task-workflow/utils/taskIntegration';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

/**
 * Property 3: Kanban columns are sorted by the step's `order` property
 *
 * **Validates: Requirements 3.2**
 *
 * For any set of steps with distinct `order` values, the Kanban columns
 * must be sorted such that for every consecutive pair (i, i+1),
 * `order[i] < order[i+1]`.
 */

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a minimal StepResponse with a given order. */
function stepArb(order: number): fc.Arbitrary<StepResponse> {
  return fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    order: fc.constant(order),
    agentId: fc.oneof(fc.constant(null), fc.uuid()),
    agencyId: fc.constant(undefined),
    description: fc.constant(null),
    numberOfReexecutions: fc.constant(null),
    subAgencyId: fc.constant(null),
    parentId: fc.constant(null),
    maxRetries: fc.constant(undefined),
    parallelChildren: fc.constant(undefined),
  }) as fc.Arbitrary<StepResponse>;
}

/**
 * Generates a list of steps with distinct `order` values (0-15 items).
 * Orders are drawn from a unique array of integers.
 */
const distinctStepsArb: fc.Arbitrary<StepResponse[]> = fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: 0, maxLength: 15 }).chain((orders) => {
  if (orders.length === 0) return fc.constant([]);
  return fc.tuple(...orders.map((o) => stepArb(o))).map((steps) => steps);
});

// ---------------------------------------------------------------------------
// Pure sorting + column building logic (mirrors production code)
// ---------------------------------------------------------------------------

/**
 * Replicates the production pattern:
 * ```ts
 * const sorted = [...steps].sort((a, b) => a.order - b.order);
 * const columns = buildColumns(tasks, sorted, agentMap, agencyName);
 * ```
 */
function buildSortedColumns(steps: StepResponse[]): { stepId: string; order: number }[] {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  const emptyTasks: TaskLike[] = [];
  const emptyAgentMap = new Map<string, AgentResponse>();
  const columns = buildColumns(emptyTasks, sorted, emptyAgentMap, 'Test Agency');
  return columns
    .filter((col) => col.stepId !== INTEGRATED_KANBAN_COLUMN_STEP_ID)
    .map((col) => ({ stepId: col.stepId, order: col.order }));
}

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe("Property 3: Kanban columns are sorted by the step's `order` property", () => {
  it('every consecutive pair satisfies order[i] < order[i+1]', () => {
    fc.assert(
      fc.property(distinctStepsArb, (steps) => {
        const columns = buildSortedColumns(steps);

        for (let i = 0; i < columns.length - 1; i++) {
          expect(columns[i].order).toBeLessThan(columns[i + 1].order);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('sorting preserves all original steps (no additions or removals)', () => {
    fc.assert(
      fc.property(distinctStepsArb, (steps) => {
        const columns = buildSortedColumns(steps);

        // Same length
        expect(columns).toHaveLength(steps.length);

        // Same set of step IDs (order-independent)
        const originalIds = new Set(steps.map((s) => s.id));
        const columnIds = new Set(columns.map((c) => c.stepId));
        expect(columnIds).toEqual(originalIds);
      }),
      { numRuns: 100 },
    );
  });

  it('sorting is idempotent: sorting already-sorted steps yields the same result', () => {
    fc.assert(
      fc.property(distinctStepsArb, (steps) => {
        const columns1 = buildSortedColumns(steps);
        // Build steps from columns1 order, then sort again
        const reorderedSteps = columns1.map((col) => {
          const original = steps.find((s) => s.id === col.stepId);
          return original!;
        });
        const columns2 = buildSortedColumns(reorderedSteps);

        expect(columns2.map((c) => c.stepId)).toEqual(columns1.map((c) => c.stepId));
      }),
      { numRuns: 100 },
    );
  });

  it('sorting does not mutate the original steps array', () => {
    fc.assert(
      fc.property(distinctStepsArb, (steps) => {
        const originalIds = steps.map((s) => s.id);
        buildSortedColumns(steps);

        // Original array should remain unchanged
        expect(steps.map((s) => s.id)).toEqual(originalIds);
      }),
      { numRuns: 100 },
    );
  });

  it('a single step produces exactly one column', () => {
    const singleStepArb = fc.integer({ min: 0, max: 999 }).chain((order) => stepArb(order).map((s) => [s]));

    fc.assert(
      fc.property(singleStepArb, (steps) => {
        const columns = buildSortedColumns(steps);
        expect(columns).toHaveLength(1);
        expect(columns[0].stepId).toBe(steps[0].id);
      }),
      { numRuns: 100 },
    );
  });

  it('an empty steps list produces no columns', () => {
    const columns = buildSortedColumns([]);
    expect(columns).toHaveLength(0);
  });
});
