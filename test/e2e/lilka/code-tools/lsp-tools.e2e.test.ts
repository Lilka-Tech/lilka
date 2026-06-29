import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool } from './setup';

describe('lsp-tools', () => {
  let fixturePath: string;

  beforeAll(async () => {
    await setupCodeToolsE2E();
    fixturePath = await createFixture('lsp-test.ts', 'const x: number = "string";');
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should get diagnostics', async () => {
    const tool = getTool('lsp_get_diagnostics');
    try {
      const result = await tool.execute({ filePath: fixturePath, timeoutMs: 1000 });
      expect(typeof result).toBe('string');
    } catch (e: any) {
      if (e.code === 'ENOENT') {
        // Skip test if LSP not installed
      } else {
        throw e;
      }
    }
  });

  it('should get definition', async () => {
    const tool = getTool('lsp_get_definition');
    try {
      const result = await tool.execute({ filePath: fixturePath, line: 0, character: 6, timeoutMs: 1000 });
      expect(typeof result).toBe('string');
    } catch (e: any) {
      if (e.code === 'ENOENT') {
        // Skip test if LSP not installed
      } else {
        throw e;
      }
    }
  });
});
