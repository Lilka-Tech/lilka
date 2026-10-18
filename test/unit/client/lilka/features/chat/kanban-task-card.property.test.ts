import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import {
  buildCardForStep,
  mapStepExecutionStatus,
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

/**
 * Property 5: Task card displays complete information
 *
 * **Validates: Requirements 3.4**
 *
 * For any task with status, input, and validation defined, the card must
 * contain: label derived from input (or agency name if input is empty),
 * short identifier (`t_` + first 6 chars of ID), correct status, and
 * validation status.
 */

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const TASK_STATUSES: TaskStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];
const STEP_EXEC_STATUSES: StepExecutionStatus[] = ['running', 'completed', 'failed', 'skipped'];
const VALIDATION_STATUSES: ValidationStatus[] = ['pending', 'approved', 'changes_requested'];

const taskStatusArb: fc.Arbitrary<TaskStatus> = fc.constantFrom(...TASK_STATUSES);
const stepExecStatusArb: fc.Arbitrary<StepExecutionStatus> = fc.constantFrom(...STEP_EXEC_STATUSES);
const validationStatusArb: fc.Arbitrary<ValidationStatus> = fc.constantFrom(...VALIDATION_STATUSES);

/** Generates a minimal StepResponse. */
function stepArb(): fc.Arbitrary<StepResponse> {
  return fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    order: fc.integer({ min: 0, max: 999 }),
    agentId: fc.oneof(fc.uuid(), fc.constant(null as string | null)),
    agencyId: fc.constant(undefined),
    description: fc.constant(null),
    numberOfReexecutions: fc.constant(null),
    subAgencyId: fc.constant(null),
    parentId: fc.constant(null),
    maxRetries: fc.constant(undefined),
    parallelChildren: fc.constant(undefined),
  }) as fc.Arbitrary<StepResponse>;
}

/** Generates a minimal AgentResponse. */
function agentArb(): fc.Arbitrary<AgentResponse> {
  return fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    description: fc.constant(''),
    systemPrompt: fc.constant(''),
  }) as fc.Arbitrary<AgentResponse>;
}

/** Generates a StepExecutionRecord for a given stepId with optional validation. */
function stepExecutionRecordArb(stepId: string): fc.Arbitrary<StepExecutionRecord> {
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
    status: stepExecStatusArb,
    attempt: fc.oneof(fc.integer({ min: 1, max: 5 }), fc.constant(undefined as number | undefined)),
    startedAt: fc.constant(undefined),
    completedAt: fc.constant(undefined),
    validation: fc.oneof(
      fc.constant(undefined as StepExecutionRecord['validation']),
      fc.record({
        status: validationStatusArb,
        feedback: fc.constant(undefined),
        updatedAt: fc.constant(undefined),
      }),
    ),
  }) as fc.Arbitrary<StepExecutionRecord>;
}

/** Agency name arbitrary. */
const agencyNameArb = fc.string({ minLength: 1, maxLength: 30 });

/**
 * Generates a complete scenario: a task, a step, an optional agent,
 * and an agency name. The task may or may not have stepExecutions
 * for the given step.
 */
const scenarioArb = stepArb().chain((step) =>
  fc
    .tuple(
      fc.oneof(
        agentArb().map((a) => ({ ...a, id: step.agentId ?? a.id })),
        fc.constant(undefined as AgentResponse | undefined),
      ),
      agencyNameArb,
      taskStatusArb,
      // input: null, short string, or long string (>58 chars)
      fc.oneof(fc.constant(null as string | null), fc.constant(''), fc.string({ minLength: 1, maxLength: 57 }), fc.string({ minLength: 59, maxLength: 120 })),
      // Whether to include a step execution record
      fc.boolean(),
      validationStatusArb,
    )
    .chain(([agent, agencyName, status, input, hasRecord, valStatus]) =>
      (hasRecord ? stepExecutionRecordArb(step.id) : fc.constant(null as StepExecutionRecord | null)).chain((record) => {
        // If we have a record, override its validation status
        const finalRecord = record
          ? {
              ...record,
              validation: { status: valStatus, feedback: undefined, updatedAt: undefined },
            }
          : null;

        const taskArb: fc.Arbitrary<TaskLike> = fc.record({
          id: fc.uuid(),
          status: fc.constant(status),
          input: fc.constant(input),
          output: fc.constant(null as string | null),
          agencyId: fc.constant(null),
          stepId: fc.constant(step.id),
          completedStepIds: fc.constant(null),
          stepExecutions: fc.constant(finalRecord ? [finalRecord] : null),
          agentVersions: fc.constant(null),
          agencyVersionId: fc.constant(null),
          agencyVersionLabel: fc.constant(null),
          createdAt: fc.integer({ min: 1704067200000, max: 1767225600000 }).map((ms) => new Date(ms).toISOString()),
        }) as fc.Arbitrary<TaskLike>;

        return taskArb.map((task) => ({
          task,
          step,
          agent,
          agencyName,
          hasRecord: !!finalRecord,
          expectedValidation: finalRecord ? valStatus : 'pending',
        }));
      }),
    ),
);

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 5: Task card displays complete information', () => {
  it('shortId always starts with "t_" and contains the first 6 chars of the task ID', () => {
    fc.assert(
      fc.property(scenarioArb, ({ task, step, agent, agencyName }) => {
        const card = buildCardForStep(task, step, agent, agencyName);

        expect(card.shortId).toBe(toShortId(task.id));
        expect(card.shortId.startsWith('t_')).toBe(true);
        expect(card.shortId).toBe(`t_${task.id.slice(0, 6)}`);
        expect(card.shortId).toHaveLength(8); // "t_" + 6 chars
      }),
      { numRuns: 100 },
    );
  });

  it('taskLabel uses input text (truncated at 55+... if >58 chars) or falls back to agency name', () => {
    fc.assert(
      fc.property(scenarioArb, ({ task, step, agent, agencyName }) => {
        const card = buildCardForStep(task, step, agent, agencyName);
        const expectedLabel = taskLabel(task, agencyName);

        expect(card.taskLabel).toBe(expectedLabel);

        const input = task.input?.trim();
        if (!input) {
          // Falls back to agency name
          expect(card.taskLabel).toBe(agencyName);
        } else if (input.length > 58) {
          // Truncated
          expect(card.taskLabel).toBe(`${input.slice(0, 55)}...`);
          expect(card.taskLabel).toHaveLength(58);
        } else {
          // Full input
          expect(card.taskLabel).toBe(input);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('status reflects the step execution record when present, otherwise queued or error on failed task step', () => {
    fc.assert(
      fc.property(scenarioArb, ({ task, step, agent, agencyName }) => {
        const card = buildCardForStep(task, step, agent, agencyName, [step]);
        const record = task.stepExecutions?.find((item) => item.stepId === step.id);
        let expectedStatus = record ? mapStepExecutionStatus(record.status) : 'queued';

        const currentStepId = task.stepId ?? task.startStepId ?? null;
        if (!record && (task.status === 'failed' || task.status === 'cancelled') && currentStepId === step.id) {
          expectedStatus = task.status === 'cancelled' ? 'cancelled' : 'error';
        }

        if (task.status === 'completed' && currentStepId === step.id) {
          expectedStatus = 'done';
        }

        // When the step is completed but the task is still live and no later activity exists, status becomes 'running'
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
      }),
      { numRuns: 100 },
    );
  });

  it('validationStatus reflects the step execution record validation status', () => {
    fc.assert(
      fc.property(scenarioArb, ({ task, step, agent, agencyName, hasRecord, expectedValidation }) => {
        const card = buildCardForStep(task, step, agent, agencyName);

        expect(card.validationStatus).toBe(expectedValidation);

        // When no record exists, validation defaults to 'pending'
        if (!hasRecord) {
          expect(card.validationStatus).toBe('pending');
        }
      }),
      { numRuns: 100 },
    );
  });
});
