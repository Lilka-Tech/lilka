import { resolveCodingAgentsRestOrigin } from '@/client/lilka/config';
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

export type CloudTaskCommentPayload = {
  id: string;
  taskId: string;
  stepId: string | null;
  authorType: 'agent' | 'user' | 'system';
  authorName: string | null;
  body: string;
  createdAt: string;
};

export type CloudTaskLiveEvent =
  | {
      type: 'snapshot';
      agencyId: string;
      tasks: CloudTaskPayload[];
      comments: CloudTaskCommentPayload[];
    }
  | {
      type: 'task.created' | 'task.status' | 'task.comment' | 'task.completed' | 'task.failed';
      agencyId: string;
      task: CloudTaskPayload;
      comment?: CloudTaskCommentPayload;
    };

export type CloudPlatformAuth = {
  accessToken: string;
  tenantId: string;
};

export async function resolveCloudPlatformAuth(getAccessToken: () => Promise<string | null>): Promise<CloudPlatformAuth | null> {
  const accessToken = await getAccessToken();
  let tenantId: string | null = null;
  try {
    tenantId = localStorage.getItem('lilka:active-tenant-id');
  } catch {
    tenantId = null;
  }
  if (!accessToken || !tenantId) return null;
  return { accessToken, tenantId };
}

async function cloudTaskApiRequest<T>(path: string, auth: CloudPlatformAuth, init?: RequestInit): Promise<T> {
  const response = await fetch(`${resolveCodingAgentsRestOrigin()}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${auth.accessToken}`,
      'x-lilka-tenant-id': auth.tenantId,
      'content-type': 'application/json',
      ...init?.headers,
    },
  });
  const body = await response.json();
  if (!response.ok) {
    const payload = body?.error ?? body;
    throw new Error(typeof payload?.message === 'string' ? payload.message : (body?.message ?? 'Cloud task request failed'));
  }
  return body as T;
}

export async function retryCloudTask(taskId: string, getAccessToken: () => Promise<string | null>): Promise<CloudTaskPayload> {
  const auth = await resolveCloudPlatformAuth(getAccessToken);
  if (!auth) throw new Error('Cloud platform auth is unavailable');
  const result = await cloudTaskApiRequest<{ task: CloudTaskPayload }>(`/v1/cloud/tasks/${taskId}/retry`, auth, { method: 'POST' });
  return result.task;
}

export async function cancelCloudTask(taskId: string, getAccessToken: () => Promise<string | null>): Promise<CloudTaskPayload> {
  const auth = await resolveCloudPlatformAuth(getAccessToken);
  if (!auth) throw new Error('Cloud platform auth is unavailable');
  const result = await cloudTaskApiRequest<{ task: CloudTaskPayload }>(`/v1/cloud/tasks/${taskId}/cancel`, auth, { method: 'POST' });
  return result.task;
}

export async function fetchCloudTaskComments(taskId: string, getAccessToken: () => Promise<string | null>): Promise<CloudTaskCommentPayload[]> {
  const auth = await resolveCloudPlatformAuth(getAccessToken);
  if (!auth) throw new Error('Cloud platform auth is unavailable');
  const result = await cloudTaskApiRequest<{ comments: CloudTaskCommentPayload[] }>(`/v1/cloud/tasks/${taskId}/comments`, auth);
  return result.comments ?? [];
}

export async function postCloudTaskComment(taskId: string, body: string, getAccessToken: () => Promise<string | null>): Promise<CloudTaskCommentPayload> {
  const auth = await resolveCloudPlatformAuth(getAccessToken);
  if (!auth) throw new Error('Cloud platform auth is unavailable');
  return cloudTaskApiRequest<CloudTaskCommentPayload>(`/v1/cloud/tasks/${taskId}/comments`, auth, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}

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
