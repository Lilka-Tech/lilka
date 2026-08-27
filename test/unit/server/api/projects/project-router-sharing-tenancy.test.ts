import { describe, expect, it, mock } from 'bun:test';
import { ProjectRouter } from '@/server/api/projects/inbound/routers/project.router';

describe('ProjectRouter shared-project tenancy boundary', () => {
  it('lists memberships across owner tenants after validating the caller tenant permission', async () => {
    const execute = mock(async (_userId: string, tenantId?: string) => {
      expect(tenantId).toBeUndefined();
      return [];
    });
    const router = {
      logger: { info: () => undefined },
      currentTenant: { require: async () => ({ userId: 'guest', tenantId: 'guest-personal-tenant' }) },
      listMyProjectsUseCase: { execute },
    };
    await ProjectRouter.prototype.listMyProjects.call(router as never, {} as never);
    expect(execute).toHaveBeenCalledWith('guest');
  });

  it('queries a shared project by membership without requiring the guest tenant to own it', async () => {
    const execute = mock(async (_userId: string, _projectId: string, tenantId?: string) => {
      expect(tenantId).toBeUndefined();
      return {
        id: 'shared',
        name: 'Shared',
        emoji: null,
        description: null,
        visibility: 'shared',
        ownerId: 'owner',
        snapshot: {},
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    });
    const router = {
      logger: { info: () => undefined },
      currentTenant: { require: async () => ({ userId: 'guest', tenantId: 'guest-personal-tenant' }) },
      queryProjectByIdUseCase: { execute },
    };
    const result = await ProjectRouter.prototype.queryProjectById.call(router as never, {} as never, 'shared');
    expect(result.id).toBe('shared');
    expect(execute).toHaveBeenCalledWith('guest', 'shared');
  });
});
