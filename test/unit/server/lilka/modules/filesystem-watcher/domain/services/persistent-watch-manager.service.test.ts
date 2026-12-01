import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { type FileChangeEvent, FileChangeHandlerContract } from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/file-change-handler.contract';
import {
  type FolderFileChangeEvent,
  PersistentFolderWatchContract,
} from '@/server/lilka/triggers/domain/filesystem-watcher/contracts/persistent-folder-watch.contract';
import { WatchFilePatternError } from '@/server/lilka/triggers/domain/filesystem-watcher/policies/watch-file-pattern.policy';
import { PersistentWatchManagerService } from '@/server/lilka/triggers/domain/filesystem-watcher/services/persistent-watch-manager.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

class FakePersistentFolderWatchAdapter extends PersistentFolderWatchContract {
  readonly acquired: string[] = [];
  readonly released: string[] = [];
  private handler?: (event: FolderFileChangeEvent) => void;

  setHandler(handler: (event: FolderFileChangeEvent) => void): void {
    this.handler = handler;
  }

  acquire(folderPath: string): void {
    this.acquired.push(folderPath);
  }

  release(folderPath: string): void {
    this.released.push(folderPath);
  }

  emit(folderPath: string, filePath: string, event: 'add' | 'change'): void {
    this.handler?.({ folderPath, filePath, event });
  }
}

describe('PersistentWatchManagerService', () => {
  let folderWatch: FakePersistentFolderWatchAdapter;
  let fileChangeHandler: { handle: ReturnType<typeof mock> };
  let service: PersistentWatchManagerService;

  beforeEach(() => {
    folderWatch = new FakePersistentFolderWatchAdapter();
    fileChangeHandler = { handle: mock(async () => {}) };

    service = new PersistentWatchManagerService(createPinoLoggerMock() as any, folderWatch, {
      get: mock((token) => (token === FileChangeHandlerContract ? fileChangeHandler : null)),
    } as any);
    service.onModuleInit();
  });

  it('registers a watch and acquires the folder', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/project',
      watchForAdditions: true,
      watchForModifications: true,
    });

    expect(folderWatch.acquired).toEqual(['/tmp/project']);
  });

  it('rejects registration when file pattern is invalid', () => {
    expect(() =>
      service.register({
        subscriberId: 'sub-1',
        folderPath: '/tmp/project',
        filePattern: '[invalid',
        watchForAdditions: true,
        watchForModifications: true,
      }),
    ).toThrow(WatchFilePatternError);

    expect(folderWatch.acquired).toEqual([]);
  });

  it('rejects registration when file pattern is excessive', () => {
    expect(() =>
      service.register({
        subscriberId: 'sub-1',
        folderPath: '/tmp/project',
        filePattern: '(a+)+$',
        watchForAdditions: true,
        watchForModifications: true,
      }),
    ).toThrow(WatchFilePatternError);

    expect(() =>
      service.register({
        subscriberId: 'sub-2',
        folderPath: '/tmp/project',
        filePattern: '^(a|aa)+$',
        watchForAdditions: true,
        watchForModifications: true,
      }),
    ).toThrow(WatchFilePatternError);

    expect(() =>
      service.register({
        subscriberId: 'sub-3',
        folderPath: '/tmp/project',
        filePattern: 'a'.repeat(257),
        watchForAdditions: true,
        watchForModifications: true,
      }),
    ).toThrow(WatchFilePatternError);

    expect(folderWatch.acquired).toEqual([]);
  });

  it('keeps the previous watch when an updated pattern is invalid', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/project',
      watchForAdditions: true,
      watchForModifications: true,
    });

    expect(() =>
      service.update({
        subscriberId: 'sub-1',
        folderPath: '/tmp/new',
        filePattern: '[invalid',
        watchForAdditions: true,
        watchForModifications: true,
      }),
    ).toThrow(WatchFilePatternError);

    expect(folderWatch.released).toEqual([]);
    expect(folderWatch.acquired).toEqual(['/tmp/project']);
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

    expect(folderWatch.released).toEqual(['/tmp/old']);
    expect(folderWatch.acquired).toEqual(['/tmp/old', '/tmp/new']);
  });

  it('unregisters a watch and releases the folder', () => {
    service.register({
      subscriberId: 'sub-1',
      folderPath: '/tmp/project',
      watchForAdditions: true,
      watchForModifications: true,
    });

    service.unregister('sub-1');

    expect(folderWatch.released).toEqual(['/tmp/project']);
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

    folderWatch.emit('/tmp/project', '/tmp/project/index.ts', 'add');
    folderWatch.emit('/tmp/project', '/tmp/project/readme.md', 'add');
    folderWatch.emit('/tmp/project', '/tmp/project/index.ts', 'change');
    folderWatch.emit('/tmp/other', '/tmp/other/index.ts', 'add');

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
