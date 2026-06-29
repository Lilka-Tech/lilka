import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool } from './setup';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';

const execAsync = promisify(exec);

describe('ast-edit', () => {
  let hasSg = false;
  let fixturePath: string;

  beforeAll(async () => {
    await setupCodeToolsE2E();
    fixturePath = await createFixture('edit-ast.ts', 'console.log("test");');
    try {
      await execAsync('which sg');
      hasSg = true;
    } catch {}
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should perform dry run AST edit', async () => {
    const tool = getTool('ast_edit');
    const result = await tool.execute({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: fixturePath, dryRun: true });
    
    expect(typeof result).toBe('string');
    if (hasSg) {
      expect(result).toContain('- console.log("test");');
      expect(result).toContain('+ console.error("test");');
    } else {
      expect(result).toContain('not installed');
    }
  });
  
  it('should perform actual AST edit', async () => {
    const tool = getTool('ast_edit');
    const result = await tool.execute({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: fixturePath, dryRun: false });
    
    if (hasSg) {
      const content = await fs.readFile(fixturePath, 'utf8');
      expect(content).toContain('console.error("test");');
    }
  });
});
