import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarnessEnvironment } from './environment.mjs';
import { createHarnessSupervisor } from './supervisor.mjs';

const repoRoot = path.resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
const defaults = [
  'test/harness/desktop/fixtures/model-http/model-http.test.ts',
  'test/harness/desktop/fixtures/acp/fixture.test.ts',
  'test/harness/desktop/fixtures/datasets/datasets.test.ts',
  'test/harness/desktop/fixtures/datasets/stream-payloads.test.ts',
  'test/harness/desktop/scenarios/backend/data-regressions.test.ts',
  'test/harness/desktop/scenarios/acp/diagnostic-buffer.test.ts',
  'test/harness/desktop/scenarios/acp-stderr.integration.test.ts',
  'test/harness/desktop/scenarios/team-quality-smoke.test.ts',
];
const targets = (process.argv.slice(2).length ? process.argv.slice(2) : defaults).map((file) => {
  const absolute = path.resolve(repoRoot, file);
  if (!absolute.startsWith(repoRoot + path.sep) || !/\.test\.[cm]?[jt]sx?$/.test(absolute)) throw new Error('Explicit workspace test files required');
  return absolute;
});
const environment = await createHarnessEnvironment();
const supervisor = await createHarnessSupervisor({ environment, repoRoot });
let timer;
let monitor;
let child;
let failure;
let code;
let outputTail = '';
let isolation;
try {
  isolation = await supervisor.proveIsolation();
  const tsconfig = JSON.parse(await readFile(path.join(repoRoot, 'tsconfig.json'), 'utf8'));
  tsconfig.compilerOptions.baseUrl = repoRoot;
  await writeFile(path.join(environment.root, 'tsconfig.json'), JSON.stringify(tsconfig));
  child = await supervisor.spawn(process.execPath, ['--no-env-file', 'test', '--timeout', '30000', ...targets], {
    cwd: environment.root,
    role: 'isolated-test-suite',
  });
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      outputTail = (outputTail + chunk.toString()).slice(-262144);
      process.stdout.write(chunk);
    });
  const safety = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('ISOLATED_SUITE_DEADLINE_120_SECONDS')), 120_000);
    monitor = setInterval(() => {
      try {
        const live = supervisor.snapshot();
        if (live.length > 32 || live.reduce((sum, row) => sum + row.rssKiB, 0) > 2048 * 1024) reject(new Error('ISOLATED_SUITE_RESOURCE_BUDGET'));
      } catch (error) {
        reject(error);
      }
    }, 1000);
  });
  code = await Promise.race([
    new Promise((resolve, reject) => {
      child.once('close', resolve);
      child.once('error', reject);
    }),
    safety,
  ]);
  if (code !== 0) throw new Error(`ISOLATED_SUITE_FAILED:${code}`);
} catch (error) {
  failure = error;
} finally {
  clearTimeout(timer);
  clearInterval(monitor);
  try {
    await supervisor.close();
  } catch (error) {
    failure = failure ? new AggregateError([failure, error]) : error;
  }
  await writeFile(
    path.join(environment.paths.artifacts, 'test-suite.json'),
    JSON.stringify({ targets, code, isolation, error: failure?.message, coverage: 'explicit-files-only', timeoutMs: 120000, maxSummedRssMiB: 2048 }, null, 2),
  );
  await writeFile(path.join(environment.paths.artifacts, 'output.log'), outputTail);
  await environment.cleanup({ preserveArtifacts: true });
  console.log(`Isolated test artifacts: ${environment.paths.artifacts}`);
}
if (failure) throw failure;
