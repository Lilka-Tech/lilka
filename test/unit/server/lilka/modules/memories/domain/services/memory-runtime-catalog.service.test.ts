import { describe, expect, it } from 'bun:test';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { AI_MEMORY_PORTABLE_WIKI_CAPABILITY, MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';

describe('MemoryRuntimeCatalogService', () => {
  const catalog = new MemoryRuntimeCatalogService();

  it('pins the verified ai-memory release for Apple Silicon', () => {
    expect(catalog.resolve(MemoryBackendKind.OPERATIONAL, 'darwin', 'arm64')).toEqual({
      backend: MemoryBackendKind.OPERATIONAL,
      version: '2.0.3',
      kind: 'archive',
      executable: 'ai-memory',
      archiveUrl: 'https://github.com/akitaonrails/ai-memory/releases/download/v2.0.3/ai-memory-macos-aarch64.tar.gz',
      sha256: '466498c3dfb59b495d5ec232622357215a571dccbe4494cc3a03afa98251143f',
    });
  });

  it('keeps direct portable-wiki mode disabled for the pinned runtime', () => {
    expect(AI_MEMORY_PORTABLE_WIKI_CAPABILITY).toEqual({
      version: '2.0.3',
      externalWikiRoot: false,
      hostManagedWikiGit: false,
    });
  });

  it('pins MemPalace in an isolated Python runtime', () => {
    expect(catalog.resolve(MemoryBackendKind.INVESTIGATIVE, 'darwin', 'arm64')).toMatchObject({
      version: '3.9.0',
      kind: 'python-package',
      executable: 'bin/mempalace-mcp',
      package: 'mempalace==3.9.0',
    });
  });

  it('fails closed on an unsupported ai-memory platform', () => {
    expect(() => catalog.resolve(MemoryBackendKind.OPERATIONAL, 'freebsd', 'arm64')).toThrow('not packaged');
  });

  it('pins a 64-character checksum for Windows x64', () => {
    const artifact = catalog.resolve(MemoryBackendKind.OPERATIONAL, 'win32', 'x64');
    expect(artifact.sha256).toHaveLength(64);
    expect(artifact.sha256).toBe('f5614fe3da119696ef31182032dc09cb145f71efcc8a401c50a339542a52e9e8');
  });
});
