import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { setupCodeToolsE2E, teardownCodeToolsE2E, createFixture, getTool, FIXTURES_DIR } from './setup';

describe('project-structure', () => {
  beforeAll(async () => {
    await setupCodeToolsE2E();
    await createFixture('src/main.ts', 'export const a = 1;');
    await createFixture('src/utils.ts', 'export function util() {}');
    await createFixture('README.md', '# Readme');
  });

  afterAll(async () => {
    await teardownCodeToolsE2E();
  });

  it('should return tree structure', async () => {
    const tool = getTool('project_structure');
    const result = await tool.execute({ path: FIXTURES_DIR });
    
    expect(typeof result).toBe('string');
    expect(result).toContain('src');
    expect(result).toContain('main.ts');
    expect(result).toContain('utils.ts');
    expect(result).toContain('README.md');
  });
});
