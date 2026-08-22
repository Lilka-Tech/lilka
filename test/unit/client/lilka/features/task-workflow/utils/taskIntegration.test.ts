import { describe, expect, it } from 'bun:test';
import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import type { TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import {
  buildTaskIntegrationIndex,
  buildSpawnedTaskGroups,
  groupCanIntegrateFromKanban,
  INTEGRATED_KANBAN_COLUMN_STEP_ID,
  resolveSpawnRootTaskId,
  taskBelongsInIntegratedColumn,
  taskCanIntegrateFromKanban,
} from '@/client/lilka/features/task-workflow/utils/taskIntegration';

function makeScope(overrides: Partial<ProjectScopeSummary> = {}): ProjectScopeSummary {
  return {
    id: 'scope-1',
    label: 'Task scope',
    status: 'review_pending',
    readOnly: false,
    pendingFeedback: false,
    workspacePath: '/tmp/worktree',
    owner: { kind: 'agency_task', taskId: 'task-1' },
    repositories: [],
    changedFiles: ['src/index.ts'],
    fileCount: 1,
    ...overrides,
  };
}

function makeTask(overrides: Partial<TaskLike> = {}): TaskLike {
  return {
    id: 'task-1',
    status: 'completed',
    input: 'hello',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('taskIntegration kanban helpers', () => {
  it('marks integrated scopes and enables integrate for actionable completed tasks', () => {
    const index = buildTaskIntegrationIndex([makeScope()]);
    const info = index.get('task-1');
    expect(info?.canIntegrate).toBe(true);
    expect(info?.integrated).toBe(false);
    expect(taskCanIntegrateFromKanban(makeTask(), info)).toBe(true);
  });

  it('allows integrate for completed tasks even when the scope has no file changes', () => {
    const index = buildTaskIntegrationIndex([
      makeScope({ status: 'failed', changedFiles: [], fileCount: 0, workspacePath: null }),
    ]);
    const info = index.get('task-1');
    expect(info?.canIntegrate).toBe(true);
    expect(taskCanIntegrateFromKanban(makeTask(), info)).toBe(true);
  });

  it('still allows showing integrate intent for completed tasks without a scope record', () => {
    expect(taskCanIntegrateFromKanban(makeTask(), undefined)).toBe(true);
  });

  it('routes integrated completed tasks to the integrated column id', () => {
    const index = buildTaskIntegrationIndex([makeScope({ status: 'integrated', readOnly: true })]);
    const info = index.get('task-1');
    expect(taskBelongsInIntegratedColumn(makeTask(), info)).toBe(true);
    expect(info?.canIntegrate).toBe(false);
  });

  it('exports a stable integrated column step id', () => {
    expect(INTEGRATED_KANBAN_COLUMN_STEP_ID).toBe('__lilka_integrated__');
  });

  it('groups only tasks spawned during step execution under their root task', () => {
    const tasks = [
      makeTask({ id: 'root', spawnedByTaskId: null }),
      makeTask({ id: 'child-a', spawnedByTaskId: 'root', createdAt: '2026-01-02T00:00:00.000Z' }),
      makeTask({ id: 'chat-task', spawnedByTaskId: null, createdAt: '2026-01-03T00:00:00.000Z' }),
    ];
    const groups = buildSpawnedTaskGroups(tasks);
    expect(groups.get('root')?.map((task) => task.id)).toEqual(['child-a']);
    expect(groups.has('chat-task')).toBe(false);
    expect(resolveSpawnRootTaskId('child-a', new Map(tasks.map((task) => [task.id, task])))).toBe('root');
  });

  it('requires every grouped task to be completed before joint integrate is enabled', () => {
    const root = makeTask({ id: 'root', status: 'completed' });
    const child = makeTask({ id: 'child', status: 'running', spawnedByTaskId: 'root' });
    const integration = { scopeId: 'scope-1', integrated: false, pendingFeedback: false, canIntegrate: true };
    expect(groupCanIntegrateFromKanban(root, [child], integration)).toBe(false);
    expect(groupCanIntegrateFromKanban(root, [makeTask({ id: 'child', status: 'completed', spawnedByTaskId: 'root' })], integration)).toBe(true);
  });
});
