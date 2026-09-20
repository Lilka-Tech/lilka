import { describe, expect, it, mock } from 'bun:test';
import { CreateProjectInviteUseCase } from '@/server/api/projects/domain/use-cases/create-project-invite.use-case';

const logger = { info: () => undefined } as any;

describe('CreateProjectInviteUseCase invite default role', () => {
  it('creates the invite with the non_manager default role', async () => {
    let saved: { role?: string } = {};
    const repository = {
      findById: async () => ({ id: 'project-1', ownerId: 'owner-1', visibility: 'shared' }),
      createInvite: mock(async (invite: any) => {
        saved = invite;
        return { id: 'invite-1', createdAt: new Date(), ...invite };
      }),
    } as any;
    const useCase = new CreateProjectInviteUseCase(logger, repository);

    await useCase.execute('owner-1', 'project-1');

    expect(saved.role).toBe('non_manager');
  });
});
