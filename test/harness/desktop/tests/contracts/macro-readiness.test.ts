import { expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHarnessEnvironment } from '../../runner/environment.mjs';
import { createHarnessSupervisor } from '../../runner/supervisor.mjs';

const platformTest = process.platform === 'darwin' ? test : test.skip;

platformTest(
  'partial macro app resolves current health dependencies without a preload and stays in its private root',
  async () => {
    const environment = await createHarnessEnvironment();
    const supervisor = await createHarnessSupervisor({ environment });
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const source = path.join(process.cwd(), 'test/performance/macro/macro-app.ts');
      const tsconfig = JSON.parse(await readFile(path.join(process.cwd(), 'tsconfig.json'), 'utf8'));
      tsconfig.compilerOptions.baseUrl = process.cwd();
      await writeFile(path.join(environment.root, 'tsconfig.json'), JSON.stringify(tsconfig));
      const script = `import { createMacroApp } from ${JSON.stringify(source)};
const fixture = await createMacroApp();
try {
  const response = await fetch(fixture.baseUrl + '/health');
  const health = await response.json();
  if (response.status !== 200 || health.database !== 'ready') throw new Error('MACRO_HEALTH_NOT_READY');
  console.log('HARNESS_MACRO_READY:' + JSON.stringify({ status: response.status, database: health.database, scope: 'partial-in-memory-macro' }));
} finally { await fixture.app.close(); }`;
      const child = await supervisor.spawn(process.execPath, ['--no-env-file', '-e', script], { role: 'macro-contract', cwd: environment.root });
      let tail = '';
      for (const stream of [child.stdout, child.stderr])
        stream.on('data', (chunk: Buffer) => {
          tail = (tail + chunk.toString()).slice(-65536);
        });
      const code = await Promise.race([
        new Promise<number | null>((resolve, reject) => {
          child.once('close', resolve);
          child.once('error', reject);
        }),
        new Promise<never>((_, reject) => {
          deadline = setTimeout(() => reject(new Error(`Macro setup deadline: ${tail.slice(-2000)}`)), 20000);
        }),
      ]);
      if (code !== 0) throw new Error(`Partial macro app failed (${code}): ${tail.slice(-4000)}`);
      expect(code).toBe(0);
      expect(tail).toContain('HARNESS_MACRO_READY:{"status":200,"database":"ready","scope":"partial-in-memory-macro"}');
    } finally {
      clearTimeout(deadline);
      await supervisor.close();
      await environment.cleanup();
    }
  },
  30000,
);
