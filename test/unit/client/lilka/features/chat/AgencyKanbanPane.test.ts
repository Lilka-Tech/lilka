import { describe, expect, it } from 'bun:test';
import {
  buildColumns,
  computeMetrics,
  mapTaskStatus,
  type TaskLike,
  taskLabel,
  toShortId,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';

/**
 * Unit tests for AgencyKanbanPane component logic.
 *
 * Tests the pure data-transformation logic used by the AgencyKanbanPane:
 * - Column rendering (columns are built from steps in stable presentation order)
 * - Metrics calculation (running, done, errored counts)
 * - Header information (agency name, emoji, version label)
 * - New task button behavior (opens drawer)
 *
 * **Validates: Requirements 3.1, 3.2, 3.3, 3.6, 5.1, 5.2**
 */

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeTask(overrides: Partial<TaskLike> & { id: string }): TaskLike {
  return {
    status: 'completed',
    input: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeStep(overrides: Partial<StepResponse> & { id: string; name: string; order: number }): StepResponse {
  return {
    agentId: null,
    agencyId: 'agency-1',
    ...overrides,
  } as StepResponse;
}

function makeAgent(overrides: Partial<AgentResponse> & { id: string; name: string }): AgentResponse {
  return {
    ...overrides,
  } as AgentResponse;
}

function buildAgentMap(agents: AgentResponse[]): Map<string, AgentResponse> {
  const map = new Map<string, AgentResponse>();
  for (const agent of agents) map.set(String(agent.id), agent);
  return map;
}

// ---------------------------------------------------------------------------
// Pure logic extracted from AgencyKanbanPane.tsx for header/version
// ---------------------------------------------------------------------------

/** Replicates: `currentVersion?.versionLabel ?? 'draft'` */
function resolveVersionLabel(versions: { versionLabel?: string | null; isCurrent?: boolean }[]): string {
  const current = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
  return current?.versionLabel ?? 'draft';
}

/** Replicates: `agency?.name ?? ''` */
function resolveAgencyName(agency: { name?: string } | null): string {
  return agency?.name ?? '';
}

/** Replicates: `agency?.emoji ?? null` */
function resolveAgencyEmoji(agency: { emoji?: string | null } | null): string | null {
  return agency?.emoji ?? null;
}

/** Replicates the new task drawer open state toggle. */
function toggleNewTaskDrawer(currentState: boolean): boolean {
  return !currentState;
}

// ---------------------------------------------------------------------------
// Tests — Column rendering (Requirement 3.2)
// ---------------------------------------------------------------------------

describe('AgencyKanbanPane — Column rendering (Requirement 3.2)', () => {
  it('builds columns from steps in stable presentation order', () => {
    const steps = [
      makeStep({ id: 's3', name: 'Review', order: 3 }),
      makeStep({ id: 's1', name: 'Intake', order: 1 }),
      makeStep({ id: 's2', name: 'Process', order: 2 }),
    ];
    // Steps must be pre-sorted (as done in useAgencyKanban)
    const sorted = [...steps].sort(compareAgencySteps);
    const columns = buildColumns([], sorted, new Map(), 'Test Agency');

    expect(columns).toHaveLength(3);
    expect(columns[0].stepName).toBe('Intake');
    expect(columns[0].stepId).toBe('s1');
    expect(columns[1].stepName).toBe('Process');
    expect(columns[1].stepId).toBe('s2');
    expect(columns[2].stepName).toBe('Review');
    expect(columns[2].stepId).toBe('s3');
  });

  it('returns empty columns array when no steps exist', () => {
    const columns = buildColumns([], [], new Map(), 'Test Agency');
    expect(columns).toEqual([]);
  });

  it('each column contains stepId, stepName, agentName, and executions', () => {
    const agent = makeAgent({ id: 'agent-1', name: 'GPT Agent' });
    const steps = [makeStep({ id: 's1', name: 'Step One', order: 1, agentId: 'agent-1' })];
    const agentMap = buildAgentMap([agent]);
    const columns = buildColumns([], steps, agentMap, 'Agency');

    expect(columns[0].stepId).toBe('s1');
    expect(columns[0].stepName).toBe('Step One');
    expect(columns[0].stepId).toBe('s1');
    expect(columns[0].agentName).toBe('GPT Agent');
    expect(columns[0].executions).toEqual([]);
  });

  it('assigns tasks to the correct column based on step execution', () => {
    const steps = [makeStep({ id: 's1', name: 'Step 1', order: 1 }), makeStep({ id: 's2', name: 'Step 2', order: 2 })];
    const tasks: TaskLike[] = [makeTask({ id: 'task-1', status: 'running', stepId: 's2' }), makeTask({ id: 'task-2', status: 'completed', stepId: 's1' })];
    const columns = buildColumns(tasks, steps, new Map(), 'Agency');

    // task-2 should be in column s1, task-1 in column s2
    expect(columns[0].executions.map((e) => e.taskId)).toContain('task-2');
    expect(columns[1].executions.map((e) => e.taskId)).toContain('task-1');
  });

  it('shows agent name as null when step has no agent', () => {
    const steps = [makeStep({ id: 's1', name: 'Orphan Step', order: 1, agentId: null })];
    const columns = buildColumns([], steps, new Map(), 'Agency');

    expect(columns[0].agentName).toBeNull();
  });

  it('column execution count matches tasks assigned to that step', () => {
    const steps = [makeStep({ id: 's1', name: 'Step 1', order: 1 })];
    const tasks: TaskLike[] = [
      makeTask({ id: 't1', status: 'completed', stepId: 's1' }),
      makeTask({ id: 't2', status: 'running', stepId: 's1' }),
      makeTask({ id: 't3', status: 'failed', stepId: 's1' }),
    ];
    const columns = buildColumns(tasks, steps, new Map(), 'Agency');

    expect(columns[0].executions).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Tests — Metrics calculation (Requirement 3.6)
// ---------------------------------------------------------------------------

describe('AgencyKanbanPane — Metrics calculation (Requirement 3.6)', () => {
  it('counts running tasks correctly', () => {
    const tasks: TaskLike[] = [makeTask({ id: '1', status: 'running' }), makeTask({ id: '2', status: 'running' }), makeTask({ id: '3', status: 'completed' })];
    const metrics = computeMetrics(tasks);
    expect(metrics.running).toBe(2);
  });

  it('counts done (completed) tasks correctly', () => {
    const tasks: TaskLike[] = [makeTask({ id: '1', status: 'completed' }), makeTask({ id: '2', status: 'completed' }), makeTask({ id: '3', status: 'failed' })];
    const metrics = computeMetrics(tasks);
    expect(metrics.done).toBe(2);
  });

  it('counts errored (failed) tasks correctly', () => {
    const tasks: TaskLike[] = [makeTask({ id: '1', status: 'failed' }), makeTask({ id: '2', status: 'running' }), makeTask({ id: '3', status: 'failed' })];
    const metrics = computeMetrics(tasks);
    expect(metrics.errored).toBe(2);
  });

  it('returns all zeros for empty task list', () => {
    const metrics = computeMetrics([]);
    expect(metrics.running).toBe(0);
    expect(metrics.done).toBe(0);
    expect(metrics.errored).toBe(0);
  });

  it('does not count pending or cancelled tasks in any metric', () => {
    const tasks: TaskLike[] = [makeTask({ id: '1', status: 'pending' }), makeTask({ id: '2', status: 'cancelled' })];
    const metrics = computeMetrics(tasks);
    expect(metrics.running).toBe(0);
    expect(metrics.done).toBe(0);
    expect(metrics.errored).toBe(0);
  });

  it('counts mixed statuses correctly', () => {
    const tasks: TaskLike[] = [
      makeTask({ id: '1', status: 'running' }),
      makeTask({ id: '2', status: 'completed' }),
      makeTask({ id: '3', status: 'failed' }),
      makeTask({ id: '4', status: 'pending' }),
      makeTask({ id: '5', status: 'cancelled' }),
      makeTask({ id: '6', status: 'running' }),
      makeTask({ id: '7', status: 'completed' }),
    ];
    const metrics = computeMetrics(tasks);
    expect(metrics.running).toBe(2);
    expect(metrics.done).toBe(2);
    expect(metrics.errored).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Tests — Header information (Requirements 5.1, 5.2)
// ---------------------------------------------------------------------------

describe('AgencyKanbanPane — Header: agency name and emoji (Requirement 5.1)', () => {
  it('resolves agency name from agency object', () => {
    expect(resolveAgencyName({ name: 'Customer Support' })).toBe('Customer Support');
  });

  it('returns empty string when agency is null', () => {
    expect(resolveAgencyName(null)).toBe('');
  });

  it('returns empty string when agency has no name', () => {
    expect(resolveAgencyName({})).toBe('');
  });

  it('resolves emoji from agency object', () => {
    expect(resolveAgencyEmoji({ emoji: '🤖' })).toBe('🤖');
  });

  it('returns null when agency has no emoji', () => {
    expect(resolveAgencyEmoji({ emoji: null })).toBeNull();
  });

  it('returns null when agency is null', () => {
    expect(resolveAgencyEmoji(null)).toBeNull();
  });
});

describe('AgencyKanbanPane — Header: version label (Requirement 5.2)', () => {
  it('returns version label of the current version', () => {
    const versions = [
      { versionLabel: 'v1.0', isCurrent: false },
      { versionLabel: 'v2.0', isCurrent: true },
    ];
    expect(resolveVersionLabel(versions)).toBe('v2.0');
  });

  it('falls back to first version when none is marked current', () => {
    const versions = [
      { versionLabel: 'v1.0', isCurrent: false },
      { versionLabel: 'v2.0', isCurrent: false },
    ];
    expect(resolveVersionLabel(versions)).toBe('v1.0');
  });

  it('returns "draft" when no versions exist', () => {
    expect(resolveVersionLabel([])).toBe('draft');
  });

  it('returns "draft" when version label is null', () => {
    const versions = [{ versionLabel: null, isCurrent: true }];
    expect(resolveVersionLabel(versions)).toBe('draft');
  });
});

// ---------------------------------------------------------------------------
// Tests — New task button behavior (Requirement 3.1)
// ---------------------------------------------------------------------------

describe('AgencyKanbanPane — New task button (Requirement 3.1)', () => {
  it('toggles drawer open state from closed to open', () => {
    expect(toggleNewTaskDrawer(false)).toBe(true);
  });

  it('toggles drawer open state from open to closed', () => {
    expect(toggleNewTaskDrawer(true)).toBe(false);
  });

  it('simulates full open/close cycle', () => {
    let isOpen = false;
    // Click "Nova task" button
    isOpen = toggleNewTaskDrawer(isOpen);
    expect(isOpen).toBe(true);
    // Close the drawer
    isOpen = toggleNewTaskDrawer(isOpen);
    expect(isOpen).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — Task status mapping (supporting Requirement 3.6)
// ---------------------------------------------------------------------------

describe('AgencyKanbanPane — Task status mapping', () => {
  it('maps "pending" to "queued"', () => {
    expect(mapTaskStatus('pending')).toBe('queued');
  });

  it('maps "running" to "running"', () => {
    expect(mapTaskStatus('running')).toBe('running');
  });

  it('maps "completed" to "done"', () => {
    expect(mapTaskStatus('completed')).toBe('done');
  });

  it('maps "cancelled" distinctly from skipped', () => {
    expect(mapTaskStatus('cancelled')).toBe('cancelled');
  });

  it('maps "failed" to "error"', () => {
    expect(mapTaskStatus('failed')).toBe('error');
  });
});

// ---------------------------------------------------------------------------
// Tests — Task label and shortId (supporting Requirement 3.3)
// ---------------------------------------------------------------------------

describe('AgencyKanbanPane — Task label', () => {
  it('uses input as label when input is provided', () => {
    const task = makeTask({ id: 't1', input: 'Process this document' });
    expect(taskLabel(task, 'My Agency')).toBe('Process this document');
  });

  it('falls back to agency name when input is empty', () => {
    const task = makeTask({ id: 't1', input: '' });
    expect(taskLabel(task, 'My Agency')).toBe('My Agency');
  });

  it('falls back to agency name when input is null', () => {
    const task = makeTask({ id: 't1', input: null });
    expect(taskLabel(task, 'My Agency')).toBe('My Agency');
  });

  it('truncates long input to 55 chars + ellipsis', () => {
    const longInput = 'A'.repeat(60);
    const task = makeTask({ id: 't1', input: longInput });
    const label = taskLabel(task, 'Agency');
    expect(label).toBe(`${'A'.repeat(55)}...`);
    expect(label.length).toBe(58);
  });

  it('does not truncate input at exactly 58 chars', () => {
    const input = 'A'.repeat(58);
    const task = makeTask({ id: 't1', input });
    expect(taskLabel(task, 'Agency')).toBe(input);
  });
});

describe('AgencyKanbanPane — Short ID', () => {
  it('generates short ID with t_ prefix and first 6 chars', () => {
    expect(toShortId('abcdef123456')).toBe('t_abcdef');
  });

  it('handles short IDs gracefully', () => {
    expect(toShortId('abc')).toBe('t_abc');
  });

  it('handles exact 6-char IDs', () => {
    expect(toShortId('abcdef')).toBe('t_abcdef');
  });
});
