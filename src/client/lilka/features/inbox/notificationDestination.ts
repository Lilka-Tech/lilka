import { projectLinesPath, projectLineTaskPath, projectWorkConversationPath } from '@/client/lilka/lib/projectWorkspaceStorage';

type Metadata = Record<string, unknown> | null | undefined;
type TaskDestination = { projectId?: string | null; agencyId?: string | null };

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/** Resolves the route for conversation-scoped notifications (project work chat or Home chat). */
export function resolveConversationNotificationDestination(metadata: Metadata): string {
  const projectId = text(metadata?.projectId);
  const conversationId = text(metadata?.conversationId);
  if (projectId) return projectWorkConversationPath(projectId, conversationId);
  if (conversationId) return `/projects?view=home&conversation=${encodeURIComponent(conversationId)}`;
  return '/projects';
}

/** Old notifications resolve ownership from the task/agency before consulting workspace history. */
export async function resolveAgencyNotificationDestination(
  metadata: Metadata,
  lookup: {
    task: (id: string) => Promise<TaskDestination | null>;
    agency: (id: string) => Promise<{ projectId?: string | null } | null>;
    lastProject: () => string | null;
  },
): Promise<string> {
  let projectId = text(metadata?.projectId);
  let agencyId = text(metadata?.agencyId);
  const taskId = text(metadata?.taskId);
  if ((!projectId || !agencyId) && taskId) {
    const task = await lookup.task(taskId).catch(() => null);
    projectId ??= text(task?.projectId);
    agencyId ??= text(task?.agencyId);
  }
  if (!projectId && agencyId) {
    const agency = await lookup.agency(agencyId).catch(() => null);
    projectId = text(agency?.projectId);
  }
  projectId ??= lookup.lastProject();
  if (!projectId || !agencyId) return '/projects';
  return taskId ? projectLineTaskPath(projectId, agencyId, taskId) : projectLinesPath(projectId, agencyId);
}
