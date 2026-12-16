import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>;

describe('Architecture: package test scripts integrity', () => {
  it('references existing test files in test:cognitive-runtime:smoke', () => {
    const command = scripts['test:cognitive-runtime:smoke'];
    expect(typeof command).toBe('string');
    expect(command).toContain('bun run test:bounded -- bun ');
    expect(command).toContain(' test ');
    const targets = [...command.matchAll(/(test\/[^\s]+\.test\.ts)/g)].map((match) => match[1]);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) expect(existsSync(target)).toBe(true);
  });
});
