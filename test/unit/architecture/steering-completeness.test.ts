import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
const runtimeDocs = [
  'docs/desktop-server/agent-orchestration/cognitive-runtime.md',
  'docs/desktop-server/knowledge/guides.md',
  'docs/desktop-server/platform/secrets.md',
];

// The old docs/product|structure|tech trees were local, ignored artifacts, so
// every completeness check was permanently skipped. Validate only shipped
// runtime documentation; a clean checkout must exercise the same assertions.
describe('Architecture: shipped runtime documentation', () => {
  for (const path of runtimeDocs) {
    const content = readFileSync(path, 'utf8');
    it(`${path} references existing source locations`, () => {
      const references = [...content.matchAll(/`(src\/[^`]+)`/g)].map((match) => match[1]);
      expect(references.length).toBeGreaterThan(0);
      for (const reference of references) expect(existsSync(reference)).toBe(true);
    });
  }

  it('documents runnable package commands', () => {
    const commands = runtimeDocs.flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/`bun run ([\w:-]+)`/g)].map((match) => match[1]));
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(typeof scripts[command]).toBe('string');
  });

  it('documents each supported execution strategy and the offline smoke', () => {
    const content = readFileSync(runtimeDocs[0], 'utf8');
    for (const strategy of ['system_2_only', 'system_1_first', 'system_2_first']) expect(content).toContain(`\`${strategy}\``);
    expect(content).toContain('bun run test:cognitive-runtime:smoke');
  });
});
