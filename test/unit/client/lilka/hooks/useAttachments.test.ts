import { describe, expect, it } from 'bun:test';
import { getFileContextDropResult, getFileContextsFromDataTransfer, LILKA_FILE_CONTEXT_MIME, useAttachments } from '@/client/lilka/hooks/useAttachments';

function createDataTransfer(data: Record<string, string>, files: Array<{ name: string; path?: string }> = []): DataTransfer {
  return {
    files,
    getData: (type: string) => data[type] ?? '',
  } as unknown as DataTransfer;
}

describe('useAttachments', () => {
  it('exports useAttachments hook', () => {
    expect(useAttachments).toBeDefined();
    expect(typeof useAttachments).toBe('function');
  });

  it('parses Lilka file context payloads with deterministic attachment ids', () => {
    const result = getFileContextDropResult(
      createDataTransfer({
        [LILKA_FILE_CONTEXT_MIME]: JSON.stringify({ path: '/workspace/src/App.tsx', name: 'App.tsx' }),
      }),
    );

    expect(result.rejectedPaths).toEqual([]);
    expect(result.attachments).toEqual([
      {
        id: 'attachment:%2Fworkspace%2Fsrc%2FApp.tsx',
        name: 'App.tsx',
        path: '/workspace/src/App.tsx',
        extension: 'tsx',
      },
    ]);
  });

  it('normalizes file URIs and ignores uri-list comments', () => {
    const result = getFileContextDropResult(
      createDataTransfer({
        'text/uri-list': '# local file\nfile:///Users/caleul/Project/src/index.ts\n',
      }),
    );

    expect(result.rejectedPaths).toEqual([]);
    expect(result.attachments[0]).toMatchObject({
      name: 'index.ts',
      path: '/Users/caleul/Project/src/index.ts',
      extension: 'ts',
    });
  });

  it('rejects empty and unsupported URI paths with feedback data', () => {
    const result = getFileContextDropResult(
      createDataTransfer({
        'text/plain': '\nhttps://example.com/file.ts\nsrc/valid.ts\nfile://remote-host/tmp/nope.ts',
      }),
    );

    expect(result.attachments.map((attachment) => attachment.path)).toEqual(['src/valid.ts']);
    expect(result.rejectedPaths).toEqual(['', 'https://example.com/file.ts', 'file://remote-host/tmp/nope.ts']);
  });

  it('deduplicates dropped attachments deterministically by path', () => {
    const result = getFileContextDropResult(
      createDataTransfer({
        'text/plain': 'src/valid.ts\nsrc/valid.ts\nsrc/other.ts',
      }),
    );

    expect(result.attachments.map((attachment) => attachment.path)).toEqual(['src/valid.ts', 'src/other.ts']);
    expect(result.attachments.map((attachment) => attachment.id)).toEqual(['attachment:src%2Fvalid.ts', 'attachment:src%2Fother.ts']);
  });

  it('keeps the legacy DataTransfer helper returning only attachments', () => {
    const attachments = getFileContextsFromDataTransfer(createDataTransfer({ 'text/plain': 'src/valid.ts' }));

    expect(attachments).toHaveLength(1);
    expect(attachments[0]?.path).toBe('src/valid.ts');
  });
});
