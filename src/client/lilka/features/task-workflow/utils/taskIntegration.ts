import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';

type IntegrationTaskLike = {
  id: string;
  status: string;
  spawnedByTaskId?: string | null;
  createdAt: string | Date;
};

export const INTEGRATED_KANBAN_COLUMN_STEP_ID = '__lilka_integrated__';

export type TaskIntegrationInfo = {
  scopeId: string;
  integrated: boolean;
  pendingFeedback: boolean;
  canIntegrate: boolean;
};

export function buildTaskIntegrationIndex(scopes: ProjectScopeSummary[]): Map<string, TaskIntegrationInfo> {
  const map = new Map<string, TaskIntegrationInfo>();
  for (const scope of scopes) {
    if (scope.owner.kind !== 'agency_task') continue;
    const taskId = scope.owner.taskId;
    const integrated = scope.status === 'integrated' || scope.readOnly;
    map.set(taskId, {
      scopeId: scope.id,
      integrated,
      pendingFeedback: scope.pendingFeedback,
      canIntegrate: !integrated && !scope.pendingFeedback,
    });
  }
  return map;
}

export function taskBelongsInIntegratedColumn(task: IntegrationTaskLike, integration: TaskIntegrationInfo | undefined): boolean {
  return task.status === 'completed' && Boolean(integration?.integrated);
}

export function taskCanIntegrateFromKanban(task: IntegrationTaskLike, integration: TaskIntegrationInfo | undefined): boolean {
  if (task.status !== 'completed') return false;
  if (integration?.integrated) return false;
  if (integration?.pendingFeedback) return false;
  return true;
}

/** Walks spawnedByTaskId until the root task created outside a step spawn chain. */
export function resolveSpawnRootTaskId<T extends IntegrationTaskLike>(taskId: string, tasksById: Map<string, T>): string {
  let currentId = taskId;
  while (true) {
    const parentId = tasksById.get(currentId)?.spawnedByTaskId;
    if (!parentId || !tasksById.has(parentId)) return currentId;
    currentId = parentId;
  }
}

/** Groups tasks spawned by an agent during step execution (spawnedByTaskId). Chat-created tasks stay standalone. */
export function buildSpawnedTaskGroups<T extends IntegrationTaskLike>(tasks: T[]): Map<string, T[]> {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const groups = new Map<string, T[]>();

  for (const task of tasks) {
    if (!task.spawnedByTaskId) continue;
    const rootId = resolveSpawnRootTaskId(task.id, tasksById);
    if (rootId === task.id) continue;
    const members = groups.get(rootId) ?? [];
    members.push(task);
    groups.set(rootId, members);
  }

  for (const members of groups.values()) {
    members.sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  }

  return groups;
}

export function resolveGroupIntegrationScope(
  rootTask: IntegrationTaskLike,
  members: IntegrationTaskLike[],
  integrationById: Map<string, TaskIntegrationInfo>,
): TaskIntegrationInfo | undefined {
  const candidates = [rootTask, ...members];
  for (const task of candidates) {
    const info = integrationById.get(task.id);
    if (info?.scopeId) return info;
  }
  return integrationById.get(rootTask.id);
}

export function groupCanIntegrateFromKanban(
  rootTask: IntegrationTaskLike,
  members: IntegrationTaskLike[],
  integration: TaskIntegrationInfo | undefined,
): boolean {
  const tasks = [rootTask, ...members];
  if (!tasks.every((task) => task.status === 'completed')) return false;
  return taskCanIntegrateFromKanban(rootTask, integration);
}
