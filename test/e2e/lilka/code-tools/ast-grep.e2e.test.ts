import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { createFixture, FIXTURES_DIR, getTool, setupCodeToolsE2E, teardownCodeToolsE2E } from './setup';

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
