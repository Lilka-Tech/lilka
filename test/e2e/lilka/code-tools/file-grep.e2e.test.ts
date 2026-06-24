import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool, FIXTURES_DIR } from './setup';

describe('file-grep (grep_search)', () => {
  beforeAll(async () => {
    await setupCodeToolsE2E();
    await createFixture('test1.txt', 'hello world\nthis is a test\nfindme here\nbye');
    await createFixture('test2.ts', 'const a = "findme";\nconsole.log(a);');
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should find text in files', async () => {
    const tool = getTool('grep_search');
    const result = await tool.execute({ query: 'findme', dirPath: FIXTURES_DIR });
    
    expect(typeof result).toBe('string');
    expect(result).toContain('test1.txt');
    expect(result).toContain('test2.ts');
    expect(result).toContain('findme');
  });
  
  it('should return no results when query does not match', async () => {
    const tool = getTool('grep_search');
    const result = await tool.execute({ query: 'nonexistentstring123', dirPath: FIXTURES_DIR });
    
    expect(result).toBe('No results found.');
  });
});
