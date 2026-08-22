import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import { buildColumns, pickTaskColumnStepId, type TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { INTEGRATED_KANBAN_COLUMN_STEP_ID } from '@/client/lilka/features/task-workflow/utils/taskIntegration';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

/**
 * Property 4: Column header displays complete step information
 *
 * **Validates: Requirements 3.3**
 *
 * For any step with an associated agent and any number of executions,
 * the column header must contain the step name, the agent name, and
 * the correct execution count for that column.
 */

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a minimal StepResponse with a given order and optional agentId. */
function stepArb(order: number, agentId: string | null): fc.Arbitrary<StepResponse> {
  return fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    order: fc.constant(order),
    agentId: fc.constant(agentId),
    agencyId: fc.constant(undefined),
    description: fc.constant(null),
    numberOfReexecutions: fc.constant(null),
    subAgencyId: fc.constant(null),
    parentId: fc.constant(null),
    maxRetries: fc.constant(undefined),
    parallelChildren: fc.constant(undefined),
  }) as fc.Arbitrary<StepResponse>;
}

/** Generates a minimal AgentResponse with a given id. */
function agentArb(agentId: string): fc.Arbitrary<AgentResponse> {
  return fc.record({
    id: fc.constant(agentId),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    description: fc.constant(''),
    systemPrompt: fc.constant(''),
  }) as fc.Arbitrary<AgentResponse>;
}

/** Generates a minimal TaskLike that targets a specific step. */
function taskForStepArb(stepId: string): fc.Arbitrary<TaskLike> {
  return fc.record({
    id: fc.uuid(),
    status: fc.constantFrom('pending' as const, 'running' as const, 'completed' as const, 'failed' as const),
    input: fc.oneof(fc.constant(null), fc.string({ minLength: 1, maxLength: 60 })),
    stepId: fc.constant(stepId),
    completedStepIds: fc.constant(null),
    stepExecutions: fc.constant(null),
    agentVersions: fc.constant(null),
    agencyVersionId: fc.constant(null),
    agencyVersionLabel: fc.constant(null),
    createdAt: fc.integer({ min: 1704067200000, max: 1767225600000 }).map((ms) => new Date(ms).toISOString()),
  }) as fc.Arbitrary<TaskLike>;
}

/**
 * Generates a complete test scenario: a list of steps (1-5), each with an
 * optional agent, and a variable number of tasks assigned to each step.
 */
const scenarioArb = fc.integer({ min: 1, max: 5 }).chain((numSteps) => {
  // Generate unique orders
  return fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: numSteps, maxLength: numSteps }).chain((orders) => {
    // For each step, decide if it has an agent
    return fc.tuple(
      ...orders.map((order) =>
        fc.boolean().chain((hasAgent) => {
          const agentId = hasAgent ? fc.uuid() : fc.constant(null as string | null);
          return agentId.chain((aid) => {
            const step = stepArb(order, aid);
            const agent = aid ? agentArb(aid) : fc.constant(null as AgentResponse | null);
            // Generate 0-4 tasks for this step
            return step.chain((s) =>
              agent.chain((a) =>
                fc.array(taskForStepArb(s.id), { minLength: 0, maxLength: 4 }).map((tasks) => ({
                  step: s,
                  agent: a,
                  tasks,
                })),
              ),
            );
          });
        }),
      ),
    );
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 4: Column header displays complete step information', () => {
  it('each column stepName matches the corresponding step name', () => {
    fc.assert(
      fc.property(scenarioArb, (entries) => {
        const steps = entries.map((e) => e.step);
        const allTasks = entries.flatMap((e) => e.tasks);
        const agentMap = new Map<string, AgentResponse>();
        for (const entry of entries) {
          if (entry.agent) {
            agentMap.set(entry.agent.id, entry.agent);
          }
        }

        const sorted = [...steps].sort((a, b) => a.order - b.order);
        const columns = buildColumns(allTasks, sorted, agentMap, 'Test Agency');

        for (const col of columns) {
          if (col.stepId === INTEGRATED_KANBAN_COLUMN_STEP_ID) {
            expect(col.stepName).toBe('Integrado');
            continue;
          }
          const matchingStep = steps.find((s) => s.id === col.stepId);
          expect(matchingStep).toBeDefined();
          expect(col.stepName).toBe(matchingStep!.name);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('each column agentName matches the agent name or is null when no agent', () => {
    fc.assert(
      fc.property(scenarioArb, (entries) => {
        const steps = entries.map((e) => e.step);
        const allTasks = entries.flatMap((e) => e.tasks);
        const agentMap = new Map<string, AgentResponse>();
        for (const entry of entries) {
          if (entry.agent) {
            agentMap.set(entry.agent.id, entry.agent);
          }
        }

        const sorted = [...steps].sort((a, b) => a.order - b.order);
        const columns = buildColumns(allTasks, sorted, agentMap, 'Test Agency');

        for (const col of columns) {
          if (col.stepId === INTEGRATED_KANBAN_COLUMN_STEP_ID) {
            expect(col.agentName).toBeNull();
            continue;
          }
          const matchingStep = steps.find((s) => s.id === col.stepId)!;
          if (matchingStep.agentId) {
            const agent = agentMap.get(matchingStep.agentId);
            expect(col.agentName).toBe(agent?.name ?? null);
          } else {
            expect(col.agentName).toBeNull();
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it('each column execution count equals the number of tasks assigned to that column', () => {
    fc.assert(
      fc.property(scenarioArb, (entries) => {
        const steps = entries.map((e) => e.step);
        const allTasks = entries.flatMap((e) => e.tasks);
        const agentMap = new Map<string, AgentResponse>();
        for (const entry of entries) {
          if (entry.agent) {
            agentMap.set(entry.agent.id, entry.agent);
          }
        }

        const sorted = [...steps].sort((a, b) => a.order - b.order);
        const columns = buildColumns(allTasks, sorted, agentMap, 'Test Agency');

        // Count tasks per column using the same logic as buildColumns
        for (const col of columns) {
          if (col.stepId === INTEGRATED_KANBAN_COLUMN_STEP_ID) {
            expect(col.executions.length).toBe(0);
            continue;
          }
          const expectedCount = allTasks.filter((task) => pickTaskColumnStepId(task, sorted) === col.stepId).length;
          expect(col.executions.length).toBe(expectedCount);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('every task appears in exactly one column', () => {
    fc.assert(
      fc.property(scenarioArb, (entries) => {
        const steps = entries.map((e) => e.step);
        const allTasks = entries.flatMap((e) => e.tasks);
        const agentMap = new Map<string, AgentResponse>();
        for (const entry of entries) {
          if (entry.agent) {
            agentMap.set(entry.agent.id, entry.agent);
          }
        }

        const sorted = [...steps].sort((a, b) => a.order - b.order);
        const columns = buildColumns(allTasks, sorted, agentMap, 'Test Agency');

        // Total executions across all columns should equal total tasks
        const totalExecutions = columns.reduce((sum, col) => sum + col.executions.length, 0);
        expect(totalExecutions).toBe(allTasks.length);

        // Each task ID should appear exactly once across all columns
        const allTaskIds = columns.flatMap((col) => col.executions.map((e) => e.taskId));
        const uniqueTaskIds = new Set(allTaskIds);
        expect(uniqueTaskIds.size).toBe(allTasks.length);
      }),
      { numRuns: 100 },
    );
  });

  it('columns with no tasks have zero executions', () => {
    // Generate steps with no tasks at all
    const emptyScenarioArb = fc.uniqueArray(fc.integer({ min: 0, max: 999 }), { minLength: 1, maxLength: 5 }).chain((orders) =>
      fc.tuple(
        ...orders.map((order) =>
          fc.boolean().chain((hasAgent) => {
            const agentId = hasAgent ? fc.uuid() : fc.constant(null as string | null);
            return agentId.chain((aid) => {
              const step = stepArb(order, aid);
              const agent = aid ? agentArb(aid) : fc.constant(null as AgentResponse | null);
              return step.chain((s) =>
                agent.map((a) => ({
                  step: s,
                  agent: a,
                  tasks: [] as TaskLike[],
                })),
              );
            });
          }),
        ),
      ),
    );

    fc.assert(
      fc.property(emptyScenarioArb, (entries) => {
        const steps = entries.map((e) => e.step);
        const agentMap = new Map<string, AgentResponse>();
        for (const entry of entries) {
          if (entry.agent) {
            agentMap.set(entry.agent.id, entry.agent);
          }
        }

        const sorted = [...steps].sort((a, b) => a.order - b.order);
        const columns = buildColumns([], sorted, agentMap, 'Test Agency');

        for (const col of columns) {
          expect(col.executions).toHaveLength(0);
        }
      }),
      { numRuns: 100 },
    );
  });
});
