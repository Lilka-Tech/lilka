import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { PersistentWatchManagerService } from '@/server/lilka/filesystem-watcher/domain/services/persistent-watch-manager.service';
import type { FileChangeEvent } from '@/server/lilka/filesystem-watcher/domain/contracts/file-change-handler.contract';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('PersistentWatchManagerService', () => {
  let folderWatch: {
    acquire: ReturnType<typeof mock>;
    release: ReturnType<typeof mock>;
    setHandler: ReturnType<typeof mock>;
  };
  let fileChangeHandler: { handle: ReturnType<typeof mock> };
  let dispatch: (folderPath: string, filePath: string, event: 'add' | 'change') => void;
  let service: PersistentWatchManagerService;

  beforeEach(() => {
    folderWatch = {
      acquire: mock(() => {}),
      release: mock(() => {}),
      setHandler: mock((handler: (event: { folderPath: string; filePath: string; event: 'add' | 'change' }) => void) => {
        dispatch = (folderPath, filePath, event) => handler({ folderPath, filePath, event });
      }),
    };
    fileChangeHandler = { handle: mock(async () => {}) };

    service = new PersistentWatchManagerService(
      createPinoLoggerMock() as any,
      folderWatch as any,
      fileChangeHandler as any,
    );
    service.onModuleInit();
  });

  it('registers a watch and acquires the folder', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/project',
      watchForAdditions: true,
      watchForModifications: true,
    });

    expect(folderWatch.acquire).toHaveBeenCalledWith('/tmp/project');
  });

  it('skips registration when file pattern is invalid', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/project',
      filePattern: '[invalid',
      watchForAdditions: true,
      watchForModifications: true,
    });

    expect(folderWatch.acquire).not.toHaveBeenCalled();
  });

  it('updates a watch and moves folder references when folder path changes', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/old',
      watchForAdditions: true,
      watchForModifications: true,
    });

    service.update({
      subscriberId: 'sub-1',
      folderPath: '/tmp/new',
      watchForAdditions: true,
      watchForModifications: true,
    });

    expect(folderWatch.release).toHaveBeenCalledWith('/tmp/old');
    expect(folderWatch.acquire).toHaveBeenCalledWith('/tmp/new');
  });

  it('unregisters a watch and releases the folder', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/project',
      watchForAdditions: true,
      watchForModifications: true,
    });

    service.unregister('sub-1');

    expect(folderWatch.release).toHaveBeenCalledWith('/tmp/project');
  });

  it('dispatches file events with folder, event-type, and pattern filtering', async () => {
    service.register({
      subscriberId: 'ts-only',
      folderPath: '/tmp/project',
      filePattern: '\\.ts$',
      watchForAdditions: true,
      watchForModifications: false,
    });
    service.register({
      subscriberId: 'all-files',
      folderPath: '/tmp/project',
      watchForAdditions: true,
      watchForModifications: true,
    });
    service.register({
      subscriberId: 'other-folder',
      folderPath: '/tmp/other',
      watchForAdditions: true,
      watchForModifications: true,
    });

    dispatch('/tmp/project', '/tmp/project/index.ts', 'add');
    dispatch('/tmp/project', '/tmp/project/readme.md', 'add');
    dispatch('/tmp/project', '/tmp/project/index.ts', 'change');
    dispatch('/tmp/other', '/tmp/other/index.ts', 'add');

    await Promise.resolve();

    const handled = fileChangeHandler.handle.mock.calls.map((call) => call[0] as FileChangeEvent);

    expect(handled).toEqual([
      { subscriberId: 'ts-only', filePath: '/tmp/project/index.ts', event: 'add' },
      { subscriberId: 'all-files', filePath: '/tmp/project/index.ts', event: 'add' },
      { subscriberId: 'all-files', filePath: '/tmp/project/readme.md', event: 'add' },
      { subscriberId: 'all-files', filePath: '/tmp/project/index.ts', event: 'change' },
      { subscriberId: 'other-folder', filePath: '/tmp/other/index.ts', event: 'add' },
    ]);
  });
});
