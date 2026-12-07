import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
const runtimeDocs = ['docs/desktop-server/agent-orchestration/cognitive-runtime.md', 'docs/desktop-server/platform/secrets.md'];

// The old docs/product|structure|tech trees were local, ignored artifacts, so
// every completeness check was permanently skipped. Validate only shipped
// runtime documentation; a clean checkout must exercise the same assertions.
describe('Architecture: shipped runtime documentation', () => {
  for (const path of runtimeDocs) {
    if (!existsSync(path)) {
      it.skip(`${path} references existing source locations`, () => undefined);
      continue;
    }
    const content = readFileSync(path, 'utf8');
    it(`${path} references existing source locations`, () => {
      const references = [...content.matchAll(/`(src\/[^`]+)`/g)].map((match) => match[1]);
      expect(references.length).toBeGreaterThan(0);
      for (const reference of references) expect(existsSync(reference)).toBe(true);
    });
  }

  it('documents runnable package commands', () => {
    const existing = runtimeDocs.filter((path) => existsSync(path));
    if (existing.length === 0) return;
    const commands = existing.flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/`bun run ([\w:-]+)`/g)].map((match) => match[1]));
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(typeof scripts[command]).toBe('string');
  });

  it('documents supported execution engines and a runnable offline smoke', () => {
    if (!existsSync(runtimeDocs[0])) return;
    const content = readFileSync(runtimeDocs[0], 'utf8');
    for (const engine of ['System 1', 'System 2', 'ACP']) expect(content).toContain(engine);
    const command = scripts['test:cognitive-runtime:smoke'];
    expect(typeof command).toBe('string');
    expect(command).toContain('bun run test:bounded -- bun test ');
    const targets = [...command.matchAll(/(test\/[^\s]+\.test\.ts)/g)].map((match) => match[1]);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) expect(existsSync(target)).toBe(true);
    expect(content).toContain('bun run test:cognitive-runtime:smoke');
  });
});
