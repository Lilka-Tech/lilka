import { describe, expect, it } from 'bun:test';
import { isTaskArchived } from '@/client/lilka/hooks/useAgencyKanban';

const now = new Date('2026-08-21T12:00:00.000Z').getTime();
const eightDaysAgo = new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString();
const sixDaysAgo = new Date(now - 6 * 24 * 60 * 60 * 1000).toISOString();

function task(status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled', updatedAt: string) {
  return { id: 'task-1', status, input: null, createdAt: updatedAt, updatedAt } as const;
}

describe('isTaskArchived', () => {
  it('archives terminal tasks after seven days', () => {
    expect(isTaskArchived(task('completed', eightDaysAgo), now)).toBe(true);
    expect(isTaskArchived(task('failed', eightDaysAgo), now)).toBe(true);
    expect(isTaskArchived(task('cancelled', eightDaysAgo), now)).toBe(true);
  });

  it('keeps recent and nonterminal tasks on the active board', () => {
    expect(isTaskArchived(task('completed', sixDaysAgo), now)).toBe(false);
    expect(isTaskArchived(task('running', eightDaysAgo), now)).toBe(false);
    expect(isTaskArchived(task('pending', eightDaysAgo), now)).toBe(false);
  });

  it('archives tasks with a manual archivedAt timestamp', () => {
    expect(isTaskArchived({ ...task('running', sixDaysAgo), archivedAt: sixDaysAgo }, now)).toBe(true);
  });
});
