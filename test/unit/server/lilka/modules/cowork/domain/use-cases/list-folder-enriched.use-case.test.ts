import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { PinoLogger } from 'nestjs-pino';
import { ListFolderEnrichedUseCase } from '@/server/lilka/cowork/domain/use-cases/list-folder-enriched.use-case';

describe('ListFolderEnrichedUseCase', () => {
  let logger: PinoLogger;
  let filesystem: {
    listDirectory: ReturnType<typeof mock>;
    readFile: ReturnType<typeof mock>;
    stat: ReturnType<typeof mock>;
    ensureDirectory: ReturnType<typeof mock>;
    moveFile: ReturnType<typeof mock>;
  };
  let useCase: ListFolderEnrichedUseCase;

  beforeEach(() => {
    logger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;

    filesystem = {
      listDirectory: mock(),
      readFile: mock(),
      stat: mock(),
      ensureDirectory: mock(),
      moveFile: mock(),
    };

    useCase = new ListFolderEnrichedUseCase(logger, filesystem as any);
  });

  test('returns a plain filesystem listing without background enrichment', async () => {
    filesystem.listDirectory.mockResolvedValue([
      {
        path: '/tmp/report.pdf',
        name: 'report.pdf',
        isDirectory: false,
        size: 1024,
        mtime: '2026-05-02T12:00:00.000Z',
        mimeHint: 'application/pdf',
      },
      {
        path: '/tmp/Archive',
        name: 'Archive',
        isDirectory: true,
      },
    ]);

    const [result, error] = await useCase.execute({ path: '/tmp' });

    expect(error).toBeNull();
    expect(filesystem.listDirectory).toHaveBeenCalledWith('/tmp');
    expect(result).toEqual({
      path: '/tmp',
      files: [
        {
          path: '/tmp/report.pdf',
          name: 'report.pdf',
          isDirectory: false,
          size: 1024,
          mtime: '2026-05-02T12:00:00.000Z',
          mimeHint: 'application/pdf',
        },
        {
          path: '/tmp/Archive',
          name: 'Archive',
          isDirectory: true,
        },
      ],
    });
    expect(Object.keys(result!.files[0]).sort()).toEqual(['isDirectory', 'mimeHint', 'mtime', 'name', 'path', 'size']);
    expect(Object.keys(result!).sort()).toEqual(['files', 'path']);
  });
});
