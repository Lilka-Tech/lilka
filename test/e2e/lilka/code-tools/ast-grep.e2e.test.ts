import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool, FIXTURES_DIR } from './setup';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

describe('ast-grep', () => {
  let hasSg = false;

  beforeAll(async () => {
    await setupCodeToolsE2E();
    await createFixture('ast.ts', 'function foo() { console.log("hello"); }\nfoo();');
    try {
      await execAsync('which sg');
      hasSg = true;
    } catch {}
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should find AST matches', async () => {
    const tool = getTool('ast_grep');
    const result = await tool.execute({ pattern: 'console.log($A)', path: FIXTURES_DIR });
    
    expect(typeof result).toBe('string');
    if (hasSg) {
      expect(result).toContain('console.log("hello")');
    } else {
      expect(result).toContain('not installed');
    }
  });
});
