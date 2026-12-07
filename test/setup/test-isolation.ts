import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Every `bun test` invocation gets private writable state, even when it bypasses
 * `test:bounded`. Without this, skill/tool tests materialize fixtures in the
 * developer's real `~/.agents` directory and leak into daily-use agents.
 */
if (!process.env.LILKA_DATA_DIR?.trim()) {
  const directory = mkdtempSync(join(tmpdir(), 'lilka-test-isolation-'));
  process.env.LILKA_DATA_DIR = directory;
  process.env.LILKA_DATABASE_PATH = join(directory, 'lilka.db');
  process.env.LILKA_MEMORY_USER_ROOT = join(directory, 'memory', 'users');
  process.env.LILKA_MEMORY_PROJECT_ROOT = join(directory, 'memory', 'projects');
  process.on('exit', () => rmSync(directory, { recursive: true, force: true }));
}
// Tool packs also default to ~/.agents; keep them out of the daily-use profile
// even when the bounded runner already provided LILKA_DATA_DIR.
if (!process.env.LILKA_AGENTS_HOME?.trim()) process.env.LILKA_AGENTS_HOME = join(process.env.LILKA_DATA_DIR, 'agents');
