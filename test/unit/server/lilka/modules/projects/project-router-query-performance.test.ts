import { describe, expect, it, mock } from 'bun:test';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';

describe('ProjectRouter project detail queries', () => {
  it('loads the project and its conversation IDs once when opening it', async () => {
    const project = { id: 'project-1', name: 'Project', createdAt: new Date(), updatedAt: new Date() };
    const execute = mock(async () => [{ project, conversationIds: ['conversation-1'] }, null]);
    const router = Object.assign(Object.create(ProjectRouter.prototype), {
      logger: { debug: () => undefined },
      queryProjectByIdUseCase: { execute },
      projectWorkspacePolicy: { validate: mock(async () => undefined) },
    }) as ProjectRouter;

    const result = await router.queryProjectById({ id: project.id });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result?.conversationIds).toEqual(['conversation-1']);
  });

  it('preserves an empty conversation list without repeating the query', async () => {
    const project = { id: 'empty-project', name: 'Empty', createdAt: new Date(), updatedAt: new Date() };
    const execute = mock(async () => [{ project, conversationIds: [] }, null]);
    const router = Object.assign(Object.create(ProjectRouter.prototype), {
      logger: { debug: () => undefined },
      queryProjectByIdUseCase: { execute },
    }) as ProjectRouter;

    expect((await router.queryProjectById({ id: project.id }))?.conversationIds).toEqual([]);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
