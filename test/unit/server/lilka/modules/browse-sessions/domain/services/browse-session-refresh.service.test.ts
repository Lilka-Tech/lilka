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

const envMock = { browseSessionRefreshEnabled: false, browseSessionRefreshPollIntervalMs: 60_000 };

describe('BrowseSessionRefreshService', () => {
  it('does not schedule polling when refresh is disabled', () => {
    const repository = { findRefreshable: mock(), findById: mock(), update: mock() };
    const browseCli = { open: mock(), get: mock() };
    const service = new BrowseSessionRefreshService(
      repository as any,
      browseCli as any,
      { browseSessionRefreshEnabled: false, browseSessionRefreshPollIntervalMs: 60_000 } as any,
      createPinoLoggerMock() as any,
    );

    service.onApplicationBootstrap();

    expect((service as any).interval).toBeNull();
  });

  it('schedules polling at the configured interval when refresh is enabled', () => {
    const repository = { findRefreshable: mock(), findById: mock(), update: mock() };
    const browseCli = { open: mock(), get: mock() };
    const service = new BrowseSessionRefreshService(
      repository as any,
      browseCli as any,
      { browseSessionRefreshEnabled: true, browseSessionRefreshPollIntervalMs: 5_000 } as any,
      createPinoLoggerMock() as any,
    );

    service.onApplicationBootstrap();

    expect((service as any).interval).not.toBeNull();
    service.onApplicationShutdown();
  });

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
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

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
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(browseCli.open).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('skips every lifecycle status that is not created or active', async () => {
    for (const status of ['starting', 'stopped', 'error', 'expired'] as const) {
      const item = session({ status });
      const repository = {
        findRefreshable: mock(async () => [item]),
        findById: mock(async () => item),
        update: mock(),
      };
      const browseCli = { open: mock(), get: mock() };
      const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

      await service.tick(new Date());

      expect(browseCli.open).not.toHaveBeenCalled();
      expect(browseCli.get).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    }
  });

  it('revalidates opt-in after selection and before calling the CLI', async () => {
    const selected = session();
    const repository = {
      findRefreshable: mock(async () => [selected]),
      findById: mock(async () => session({ refreshEnabled: false })),
      update: mock(),
    };
    const browseCli = { open: mock(), get: mock() };
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(browseCli.open).not.toHaveBeenCalled();
    expect(browseCli.get).not.toHaveBeenCalled();
  });

  it('prefers refreshUrl over the last visited URL', async () => {
    const item = session({ refreshUrl: 'https://example.com/refresh', lastUrl: 'https://example.com/last' });
    const repository = {
      findRefreshable: mock(async () => [item]),
      findById: mock(async () => item),
      update: mock(async (input) => session(input)),
    };
    const browseCli = {
      open: mock(async () => ({ stdout: '', stderr: '', exitCode: 0, signal: null, command: 'browse open' })),
      get: mock(),
    };
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(browseCli.open).toHaveBeenCalledWith(item, 'https://example.com/refresh', { wait: 'domcontentloaded', timeoutMs: 20_000 });
    expect(browseCli.get).not.toHaveBeenCalled();
  });

  it('uses a title read when no refresh or last URL exists', async () => {
    const item = session({ refreshUrl: null, lastUrl: null });
    const repository = {
      findRefreshable: mock(async () => [item]),
      findById: mock(async () => item),
      update: mock(async (input) => session(input)),
    };
    const browseCli = {
      open: mock(),
      get: mock(async () => ({ stdout: 'Gmail', stderr: '', exitCode: 0, signal: null, command: 'browse get title' })),
    };
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

    await service.tick(new Date());

    expect(browseCli.open).not.toHaveBeenCalled();
    expect(browseCli.get).toHaveBeenCalledWith(item, 'title');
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
    const service = new BrowseSessionRefreshService(repository as any, browseCli as any, envMock as any, createPinoLoggerMock() as any);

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
