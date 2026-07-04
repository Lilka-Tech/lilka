import { describe, expect, it, mock } from 'bun:test';
import type { BrowseSessionEntity } from '@/server/lilka/browse-sessions/domain/entities/browse-session.entity';
import { BrowseSessionRefreshService } from '@/server/lilka/browse-sessions/domain/services/browse-session-refresh.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function session(partial: Partial<BrowseSessionEntity> = {}): BrowseSessionEntity {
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
    status: 'active',
    lastUrl: 'https://mail.google.com',
    refreshEnabled: true,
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

describe('BrowseSessionRefreshService', () => {
  it('refreshes active opt-in sessions through browse open', async () => {
    const item = session();
    const repository = {
      findRefreshable: mock(async () => [item]),
      findById: mock(async () => item),
      update: mock(async (input) => session(input)),
    };
    const browseCli = {
      open: mock(async () => ({ stdout: '', stderr: '', exitCode: 0, signal: null, command: 'browse open' })),
      get: mock(async () => ({ stdout: 'Gmail', stderr: '', exitCode: 0, signal: null, command: 'browse get title' })),
    };
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(browseCli.open).toHaveBeenCalledWith(item, 'https://mail.google.com', { wait: 'domcontentloaded', timeoutMs: 20_000 });
    expect(repository.update).toHaveBeenCalledWith(expect.objectContaining({ id: item.id, status: 'active' }));
  });

  it('skips sessions without refresh opt-in', async () => {
    const item = session({ refreshEnabled: false });
    const repository = {
      findRefreshable: mock(async () => [item]),
      findById: mock(async () => item),
      update: mock(),
    };
    const browseCli = {
      open: mock(),
      get: mock(),
    };
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(browseCli.open).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('records refresh errors without disabling future retries', async () => {
    const item = session();
    const repository = {
      findRefreshable: mock(async () => [item]),
      findById: mock(async () => item),
      update: mock(async (input) => session(input)),
    };
    const browseCli = {
      open: mock(async () => {
        throw new Error('network failed');
      }),
      get: mock(),
    };
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(repository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: item.id,
        status: 'active',
        metadata: expect.objectContaining({ refreshError: 'network failed' }),
      }),
    );
  });
});
