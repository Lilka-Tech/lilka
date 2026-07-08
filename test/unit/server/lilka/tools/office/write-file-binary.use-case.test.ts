import { describe, expect, it } from 'bun:test';
import type { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { WriteFileBinaryUseCase } from '@/server/lilka/filesystem/domain/use-cases/write-file-binary.use-case';

const noopLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as ConstructorParameters<typeof WriteFileBinaryUseCase>[0];

describe('WriteFileBinaryUseCase', () => {
  it('decodes base64 to a Buffer and forwards it to writeRawFile with the project root', async () => {
    const calls: Array<{ path: string; content: Buffer; projectRoot?: string }> = [];
    const fakeFs = {
      writeRawFile: async (path: string, content: Buffer, projectRoot?: string) => {
        calls.push({ path, content, projectRoot });
        return {} as never;
      },
    } as unknown as LocalFilesystemContract;

    const useCase = new WriteFileBinaryUseCase(noopLogger, fakeFs);
    const base64 = Buffer.from('olá mundo binário', 'utf-8').toString('base64');
    await useCase.execute('/workspace/file.bin', base64, '/workspace');

    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/workspace/file.bin');
    expect(calls[0].projectRoot).toBe('/workspace');
    expect(Buffer.isBuffer(calls[0].content)).toBe(true);
    expect(calls[0].content.toString('utf-8')).toBe('olá mundo binário');
  });
});
