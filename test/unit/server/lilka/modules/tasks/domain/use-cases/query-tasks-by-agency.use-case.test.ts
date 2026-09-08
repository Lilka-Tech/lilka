import { describe, expect, it } from 'bun:test';
import { QueryTasksByAgencyUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks-by-agency.use-case';

describe('QueryTasksByAgencyUseCase', () => {
  it('queries the workspace using ownership discovered from the agency tasks', async () => {
    let receivedId = '';
    let workspaceArgs: unknown[] = [];
    const useCase = new QueryTasksByAgencyUseCase(
      {
        findByAgencyWorkspace: async (...args: unknown[]) => {
          workspaceArgs = args;
          return [];
        },
        findByAgencyId: async (id: string) => {
          receivedId = id;
          return [{ projectId: 'project-a' }];
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('agency-1');
    expect(result).toEqual([]);
    expect(receivedId).toBe('agency-1');
    expect(workspaceArgs).toEqual(['agency-1', 'project-a', undefined]);
  });
});
