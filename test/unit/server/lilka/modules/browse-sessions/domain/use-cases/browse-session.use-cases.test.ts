import { describe, expect, it, mock } from 'bun:test';
import type { BrowseSessionEntity } from '@/server/lilka/browse-sessions/domain/entities/browse-session.entity';
import { BrowseSessionNameService } from '@/server/lilka/browse-sessions/domain/services/browse-session-name.service';
import { CreateBrowseSessionUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/create-browse-session.use-case';
import { ResolveBrowseSessionUseCase } from '@/server/lilka/browse-sessions/domain/use-cases/resolve-browse-session.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function session(partial: Partial<BrowseSessionEntity>): BrowseSessionEntity {
  return {
    id: 'session-1',
    name: 'Gmail',
    cliSessionName: 'lilka-user-gmail-abc',
    scope: 'user',
    projectId: null,
    agencyId: null,
    agentId: null,
    target: 'local',
    headless: true,
    defaultForScope: true,
    status: 'created',
    lastUrl: null,
    refreshEnabled: false,
    refreshIntervalMinutes: 30,
    refreshUrl: null,
    lastRefreshAt: null,
    lastUsedAt: null,
    lastSnapshotAt: null,
    lastScreenshotAt: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  };
}

describe('browse session use-cases', () => {
  it('defaults the interval while keeping refresh opt-in omitted for the repository default', async () => {
    const repository = {
      create: mock(async (input) => session({ ...input, id: 'created' })),
    };
    const useCase = new CreateBrowseSessionUseCase(repository as any, new BrowseSessionNameService(), createPinoLoggerMock() as any);

    await useCase.execute({ name: 'Sem refresh', scope: 'user' });

    const createdInput = repository.create.mock.calls[0]?.[0];
    expect(createdInput).toEqual(expect.objectContaining({ name: 'Sem refresh', scope: 'user', refreshIntervalMinutes: 30 }));
    expect(createdInput).not.toHaveProperty('refreshEnabled');
  });

  it('creates a scoped session with deterministic cli session name', async () => {
    const repository = {
      create: mock(async (input) => session({ ...input, id: 'created' })),
    };
    const useCase = new CreateBrowseSessionUseCase(repository as any, new BrowseSessionNameService(), createPinoLoggerMock() as any);

    const result = await useCase.execute({
      name: 'Gmail Principal',
      scope: 'agent',
      agentId: 'agent-1',
      defaultForScope: true,
      refreshEnabled: true,
      refreshIntervalMinutes: 15,
    });

    expect(result.id).toBe('created');
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Gmail Principal',
        scope: 'agent',
        agentId: 'agent-1',
        cliSessionName: expect.stringContaining('lilka-agent-gmail-principal-'),
      }),
    );
  });

  it('rejects agent scoped sessions without agentId', async () => {
    const useCase = new CreateBrowseSessionUseCase({ create: mock() } as any, new BrowseSessionNameService(), createPinoLoggerMock() as any);

    await expect(
      useCase.execute({
        name: 'Gmail',
        scope: 'agent',
      }),
    ).rejects.toThrow('agentId is required');
  });

  it('resolves session by id before falling back to scoped defaults', async () => {
    const repository = {
      findById: mock(async () => session({ id: 'explicit' })),
      findDefault: mock(async () => null),
    };
    const useCase = new ResolveBrowseSessionUseCase(repository as any, createPinoLoggerMock() as any);

    const result = await useCase.execute({ sessionId: 'explicit', context: { agentId: 'agent-1' } });

    expect(result.id).toBe('explicit');
    expect(repository.findDefault).not.toHaveBeenCalled();
  });

  it('resolves agent, agency, project, then user default sessions', async () => {
    const repository = {
      findById: mock(async () => null),
      findDefault: mock(async (query) => (query.scope === 'project' ? session({ id: 'project-default', scope: 'project', projectId: query.projectId }) : null)),
    };
    const useCase = new ResolveBrowseSessionUseCase(repository as any, createPinoLoggerMock() as any);

    const result = await useCase.execute({ context: { agentId: 'agent-1', agencyId: 'agency-1', projectId: 'project-1' } });

    expect(result.id).toBe('project-default');
    expect(repository.findDefault).toHaveBeenNthCalledWith(1, { scope: 'agent', agentId: 'agent-1' });
    expect(repository.findDefault).toHaveBeenNthCalledWith(2, { scope: 'agency', agencyId: 'agency-1' });
    expect(repository.findDefault).toHaveBeenNthCalledWith(3, { scope: 'project', projectId: 'project-1' });
  });
});
