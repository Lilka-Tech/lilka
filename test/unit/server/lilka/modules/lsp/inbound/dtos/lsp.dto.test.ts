import { describe, expect, test } from 'bun:test';
import { SubscribeLspSchema } from '@/server/lilka/lsp/inbound/dtos/lsp.dto';

describe('lsp.dto', () => {
  test('requires an explicit language id when subscribing to LSP', () => {
    expect(() => SubscribeLspSchema.parse({ rootPath: '/tmp/project' })).toThrow();
    const parsed = SubscribeLspSchema.parse({ rootPath: '/tmp/project', languageId: 'typescript' });

    expect(parsed.rootPath).toBe('/tmp/project');
    expect(parsed.languageId).toBe('typescript');
  });
});
