import type { TaskLike, TaskStatus } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { AGENCY_KANBAN_TASK_LIMIT } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';

export type CloudTaskPayload = {
  id: string;
  tenantId: string;
  projectId: string;
  agencyId: string;
  cloudRunId: string;
  status: TaskStatus;
  executionVenue: 'cloud';
  trigger: Record<string, unknown>;
  output: string | null;
  terminalAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CloudTaskLiveEvent =
  | {
      type: 'snapshot';
      agencyId: string;
      tasks: CloudTaskPayload[];
      comments: Array<{ taskId: string }>;
    }
  | {
      type: 'task.created' | 'task.status' | 'task.comment' | 'task.completed' | 'task.failed';
      agencyId: string;
      task: CloudTaskPayload;
      comment?: { taskId: string };
    };

export function isCloudExecutionTask(task: { executionVenue?: string | null } | null | undefined): boolean {
  return task?.executionVenue === 'cloud';
}

export function extractCloudTaskInput(trigger: Record<string, unknown>): string | null {
  if (trigger.payload !== undefined) {
    const payload = trigger.payload;
    if (typeof payload === 'string') return payload;
    try {
      return JSON.stringify(payload);
    } catch {
      return String(payload);
    }
  }

  const input = trigger.input;
  if (typeof input === 'string') return input;
  if (input !== undefined) {
    try {
      return JSON.stringify(input);
    } catch {
      return String(input);
    }
  }

  const type = typeof trigger.type === 'string' ? trigger.type : null;
  if (type === 'webhook') return 'Webhook trigger';
  if (type) return `${type} trigger`;
  return null;
}

export function mapCloudTaskPayloadToTaskLike(payload: CloudTaskPayload): TaskLike {
  return {
    id: payload.id,
    status: payload.status,
    input: extractCloudTaskInput(payload.trigger),
    output: payload.output,
    agencyId: payload.agencyId,
    projectId: payload.projectId,
    executionVenue: 'cloud',
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt,
    archivedAt: payload.terminalAt,
    stepExecutions: [],
  };
}

function sortTasksByCreatedAt(tasks: TaskLike[]): TaskLike[] {
  return [...tasks].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
}

export function mergeAgencyKanbanWithCloudSnapshot(tasks: TaskLike[], cloudTasks: TaskLike[]): TaskLike[] {
  const localTasks = tasks.filter((task) => !isCloudExecutionTask(task));
  return sortTasksByCreatedAt([...localTasks, ...cloudTasks]).slice(0, AGENCY_KANBAN_TASK_LIMIT);
}

export function upsertCloudTaskInKanban(tasks: TaskLike[], cloudTask: TaskLike): TaskLike[] {
  const index = tasks.findIndex((task) => task.id === cloudTask.id);
  if (index === -1) {
    return sortTasksByCreatedAt([cloudTask, ...tasks]).slice(0, AGENCY_KANBAN_TASK_LIMIT);
  }

  const next = [...tasks];
  next[index] = { ...next[index], ...cloudTask, executionVenue: 'cloud' };
  return next;
}

export function applyCloudTaskLiveEvent(tasks: TaskLike[], event: CloudTaskLiveEvent): TaskLike[] {
  if (event.type === 'snapshot') {
    const cloudTasks = event.tasks.map((task) => mapCloudTaskPayloadToTaskLike(task));
    return mergeAgencyKanbanWithCloudSnapshot(tasks, cloudTasks);
  }

  const cloudTask = mapCloudTaskPayloadToTaskLike(event.task);
  return upsertCloudTaskInKanban(tasks, cloudTask);
}
