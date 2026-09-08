import { execFileSync, spawn } from 'node:child_process';

// Invoke through test:bounded: children inherit its process group so timeout and
// memory enforcement cover the whole run. Native addon caches and Bun module
// mocks must not leak between independently configured history test files.
const files = execFileSync('rg', ['--files', 'test/integration/server/lilka', 'test/unit/server/lilka/modules/memories'], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter((path) => (path.startsWith('test/integration/') ? /\/history-.*\.test\.ts$/.test(path) : /history|chronicle/.test(path)))
  .sort();
const failures = [];
for (const file of files) {
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['test', file], { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
  });
  if (code !== 0) failures.push(file);
}
console.log(`History isolated regression: ${files.length} files, ${failures.length} failed files`);
for (const file of failures) console.error(`Failed: ${file}`);
process.exitCode = failures.length ? 1 : 0;
