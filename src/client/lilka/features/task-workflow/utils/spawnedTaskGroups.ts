type SpawnedTaskLike = {
  id: string;
  status: string;
  spawnedByTaskId?: string | null;
  createdAt: string | Date;
};

export function resolveSpawnRootTaskId<T extends SpawnedTaskLike>(taskId: string, tasksById: Map<string, T>): string {
  let currentId = taskId;
  while (true) {
    const parentId = tasksById.get(currentId)?.spawnedByTaskId;
    if (!parentId || !tasksById.has(parentId)) return currentId;
    currentId = parentId;
  }
}

export function buildSpawnedTaskGroups<T extends SpawnedTaskLike>(tasks: T[]): Map<string, T[]> {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const groups = new Map<string, T[]>();
  for (const task of tasks) {
    if (!task.spawnedByTaskId) continue;
    const rootId = resolveSpawnRootTaskId(task.id, tasksById);
    if (rootId === task.id) continue;
    groups.set(rootId, [...(groups.get(rootId) ?? []), task]);
  }
  for (const members of groups.values()) members.sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  return groups;
}
