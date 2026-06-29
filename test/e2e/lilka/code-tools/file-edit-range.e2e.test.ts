import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool } from './setup';
import * as fs from 'node:fs/promises';

describe('file-edit-range', () => {
  let fixturePath: string;

  beforeAll(async () => {
    await setupCodeToolsE2E();
    fixturePath = await createFixture('edit-test.txt', 'line1\nline2\nline3\nline4');
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should replace lines in a file', async () => {
    const tool = getTool('file_edit_range');
    const result = await tool.execute({ path: fixturePath, startLine: 2, endLine: 3, content: 'new-line2\nnew-line3' });
    
    expect(result).toContain('Successfully replaced');
    const content = await fs.readFile(fixturePath, 'utf8');
    expect(content).toBe('line1\nnew-line2\nnew-line3\nline4');
  });
});
