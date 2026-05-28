import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { PinoLogger } from 'nestjs-pino';
import { DiffFilesUseCase } from '@/server/lilka/filesystem/domain/use-cases/diff-files.use-case';

describe('DiffFilesUseCase', () => {
  let logger: PinoLogger;
  let readFileBinaryUseCase: { execute: ReturnType<typeof mock> };
  let getFileStatUseCase: { execute: ReturnType<typeof mock> };
  let fileHash: { hash: ReturnType<typeof mock> };
  let useCase: DiffFilesUseCase;

  beforeEach(() => {
    logger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;
    readFileBinaryUseCase = { execute: mock() };
    getFileStatUseCase = { execute: mock() };
    fileHash = { hash: mock() };
    useCase = new DiffFilesUseCase(logger, readFileBinaryUseCase as any, getFileStatUseCase as any, fileHash as any);
  });

  test('compares two files by hash and returns their sizes', async () => {
    readFileBinaryUseCase.execute
      .mockResolvedValueOnce([{ base64: Buffer.from('alpha').toString('base64'), mimeType: 'text/plain' }, null])
      .mockResolvedValueOnce([{ base64: Buffer.from('beta').toString('base64'), mimeType: 'text/plain' }, null]);
    getFileStatUseCase.execute
      .mockResolvedValueOnce([{ size: 5, created: '', modified: '', accessed: '', isDirectory: false, isFile: true }, null])
      .mockResolvedValueOnce([{ size: 4, created: '', modified: '', accessed: '', isDirectory: false, isFile: true }, null]);
    fileHash.hash.mockReturnValueOnce('hash-a').mockReturnValueOnce('hash-b');

    const [result, error] = await useCase.execute({ pathA: '/tmp/a.txt', pathB: '/tmp/b.txt' });

    expect(error).toBeNull();
    expect(result).toEqual({
      identical: false,
      hashA: 'hash-a',
      hashB: 'hash-b',
      sizeA: 5,
      sizeB: 4,
    });
  });
});
