import { describe, expect, it, mock } from 'bun:test';
import { resolveAgencyNotificationDestination, resolveConversationNotificationDestination } from '@/client/lilka/features/inbox/notificationDestination';

function lookup() {
  return {
    task: mock(
      async (
        _id: string,
      ): Promise<{
        projectId?: string | null;
        agencyId?: string | null;
      } | null> => null,
    ),
    agency: mock(async (_id: string): Promise<{ projectId?: string | null } | null> => null),
    lastProject: mock(() => 'previous-project'),
  };
}

describe('agency notification destination', () => {
  it('uses the notification project instead of the last workspace', async () => {
    const queries = lookup();
    expect(await resolveAgencyNotificationDestination({ projectId: 'owner', agencyId: 'agency', taskId: 'task' }, queries)).toBe(
      '/projects/owner/work?view=agencies&agency=agency&task=task',
    );
    expect(queries.task).not.toHaveBeenCalled();
    expect(queries.agency).not.toHaveBeenCalled();
    expect(queries.lastProject).not.toHaveBeenCalled();
  });
  it('resolves a legacy task notification to its owning project and agency', async () => {
    const queries = lookup();
    queries.task.mockResolvedValue({ projectId: 'owner', agencyId: 'agency' });
    expect(await resolveAgencyNotificationDestination({ taskId: 'task' }, queries)).toBe('/projects/owner/work?view=agencies&agency=agency&task=task');
    expect(queries.task).toHaveBeenCalledWith('task');
    expect(queries.lastProject).not.toHaveBeenCalled();
  });
  it('resolves legacy agency ownership when task ownership is absent', async () => {
    const queries = lookup();
    queries.agency.mockResolvedValue({ projectId: 'owner' });
    expect(await resolveAgencyNotificationDestination({ agencyId: 'agency' }, queries)).toBe('/projects/owner/work?view=agencies&agency=agency');
    expect(queries.agency).toHaveBeenCalledWith('agency');
  });
  it('retains the workspace fallback only after unavailable legacy lookups', async () => {
    const queries = lookup();
    queries.task.mockRejectedValue(new Error('task unavailable'));
    queries.agency.mockRejectedValue(new Error('agency unavailable'));
    expect(await resolveAgencyNotificationDestination({ agencyId: 'agency', taskId: 'task' }, queries)).toBe(
      '/projects/previous-project/work?view=agencies&agency=agency&task=task',
    );
    expect(queries.task).toHaveBeenCalled();
    expect(queries.agency).toHaveBeenCalled();
  });
  it('keeps a metadata project while recovering the missing agency from a task', async () => {
    const queries = lookup();
    queries.task.mockResolvedValue({ projectId: 'other', agencyId: 'agency' });
    expect(await resolveAgencyNotificationDestination({ projectId: 'owner', taskId: 'task' }, queries)).toBe(
      '/projects/owner/work?view=agencies&agency=agency&task=task',
    );
  });
  it('opens the project list when the agency cannot be resolved', async () => {
    expect(await resolveAgencyNotificationDestination({ taskId: 'missing' }, lookup())).toBe('/projects');
  });
});

describe('conversation notification destination', () => {
  it('routes project conversation notifications directly to the project work conversation', () => {
    expect(resolveConversationNotificationDestination({ projectId: 'proj-tw', conversationId: 'conv-123' })).toBe(
      '/projects/proj-tw/work?conversation=conv-123',
    );
  });

  it('routes global home conversation notifications to Home with the conversation query param', () => {
    expect(resolveConversationNotificationDestination({ conversationId: 'conv-home' })).toBe('/projects?view=home&conversation=conv-home');
  });

  it('falls back to projects when neither project nor conversation is present', () => {
    expect(resolveConversationNotificationDestination(null)).toBe('/projects');
  });
});
