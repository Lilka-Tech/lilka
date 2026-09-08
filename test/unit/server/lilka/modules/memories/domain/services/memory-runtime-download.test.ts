import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';

it('enforces the expected model download size while streaming, including missing content-length', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-runtime-download-'));
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('fixture'));
            controller.close();
          },
        }),
      ),
  });
  try {
    const service = new MemoryRuntimeInstallService({} as any, new MemoryRuntimeCatalogService());
    const download = (bytes: number, name: string) => (service as any).download(`http://127.0.0.1:${server.port}`, join(root, name), bytes);
    await download(7, 'exact');
    expect(await readFile(join(root, 'exact'), 'utf8')).toBe('fixture');
    await expect(download(6, 'oversized')).rejects.toThrow('exceeds expected size');
    await expect(download(8, 'incomplete')).rejects.toThrow('incomplete');
  } finally {
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
