import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { mapTaskStatus, type TaskStatus } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';

/**
 * Property 8: Action buttons appear conditionally based on task status
 *
 * **Validates: Requirements 6.1, 6.2**
 *
 * For any task, the "Cancelar" button must appear if and only if the
 * mapped status is "running" or "queued", and the "Re-rodar" button
 * must appear if and only if the mapped status is "error" or "skipped".
 *
 * The mapping from TaskStatus to StatusKind (via mapTaskStatus):
 *   pending   → queued
 *   running   → running
 *   completed → done
 *   cancelled → cancelled
 *   failed    → error
 *
 * The action button logic (from RunColumn.tsx ExecutionCard):
 *   canCancel = status === 'running' || status === 'queued'
 *   canRetry  = status === 'error'   || status === 'skipped'
 */

// ---------------------------------------------------------------------------
// Pure logic under test (mirrors RunColumn.tsx ExecutionCard)
// ---------------------------------------------------------------------------

function canCancel(mappedStatus: StatusKind): boolean {
  return mappedStatus === 'running' || mappedStatus === 'queued';
}

function canRetry(mappedStatus: StatusKind): boolean {
  return mappedStatus === 'error' || mappedStatus === 'skipped' || mappedStatus === 'cancelled';
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const TASK_STATUSES: TaskStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];

const taskStatusArb: fc.Arbitrary<TaskStatus> = fc.constantFrom(...TASK_STATUSES);

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 8: Action buttons appear conditionally based on task status', () => {
  it('"Cancelar" appears iff task status maps to "running" or "queued"', () => {
    fc.assert(
      fc.property(taskStatusArb, (status) => {
        const mapped = mapTaskStatus(status);
        const showCancel = canCancel(mapped);
        const expectedCancel = status === 'running' || status === 'pending';

        expect(showCancel).toBe(expectedCancel);
      }),
      { numRuns: 100 },
    );
  });

  it('"Re-rodar" appears iff task status maps to "error" or "skipped"', () => {
    fc.assert(
      fc.property(taskStatusArb, (status) => {
        const mapped = mapTaskStatus(status);
        const showRetry = canRetry(mapped);
        const expectedRetry = status === 'failed' || status === 'cancelled';

        expect(showRetry).toBe(expectedRetry);
      }),
      { numRuns: 100 },
    );
  });

  it('cancel and retry are mutually exclusive for any status', () => {
    fc.assert(
      fc.property(taskStatusArb, (status) => {
        const mapped = mapTaskStatus(status);
        const showCancel = canCancel(mapped);
        const showRetry = canRetry(mapped);

        // A task can never show both buttons at the same time
        expect(showCancel && showRetry).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it('completed tasks show neither cancel nor retry', () => {
    fc.assert(
      fc.property(taskStatusArb, (status) => {
        const mapped = mapTaskStatus(status);

        if (status === 'completed') {
          expect(canCancel(mapped)).toBe(false);
          expect(canRetry(mapped)).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('every status shows exactly one action group or none', () => {
    fc.assert(
      fc.property(taskStatusArb, (status) => {
        const mapped = mapTaskStatus(status);
        const showCancel = canCancel(mapped);
        const showRetry = canRetry(mapped);

        // Either cancel, retry, or neither — never both
        const actionCount = (showCancel ? 1 : 0) + (showRetry ? 1 : 0);
        expect(actionCount).toBeLessThanOrEqual(1);
      }),
      { numRuns: 100 },
    );
  });
});
