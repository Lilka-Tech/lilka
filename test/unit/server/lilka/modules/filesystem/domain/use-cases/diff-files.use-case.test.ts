import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { PinoLogger } from 'nestjs-pino';
import { DiffFilesUseCase } from '@/server/lilka/filesystem/domain/use-cases/diff-files.use-case';

describe('DiffFilesUseCase', () => {
  let logger: PinoLogger;
  let readFileBinaryUseCase: { execute: ReturnType<typeof mock> };
  let getFileStatUseCase: { execute: ReturnType<typeof mock> };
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
    useCase = new DiffFilesUseCase(logger, readFileBinaryUseCase as any, getFileStatUseCase as any);
  });

  test('compares two files by hash and returns their sizes', async () => {
    readFileBinaryUseCase.execute
      .mockResolvedValueOnce({ base64: Buffer.from('alpha').toString('base64'), mimeType: 'text/plain' })
      .mockResolvedValueOnce({ base64: Buffer.from('beta').toString('base64'), mimeType: 'text/plain' });
    getFileStatUseCase.execute
      .mockResolvedValueOnce({ size: 5 })
      .mockResolvedValueOnce({ size: 4 });

    const result = await useCase.execute({ pathA: '/tmp/a.txt', pathB: '/tmp/b.txt' });

    expect(result.identical).toBe(false);
    expect(result.hashA).not.toBe(result.hashB);
    expect(result.sizeA).toBe(5);
    expect(result.sizeB).toBe(4);
  });
});
