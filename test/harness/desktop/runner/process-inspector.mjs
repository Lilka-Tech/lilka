import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** libproc avoids invoking macOS setuid /bin/ps from an inherited Seatbelt. */
export async function prepareHarnessProcessInspector({ paths, env }) {
  if (process.platform !== 'darwin') return;
  const directory = path.join(paths.data, 'tools');
  await mkdir(directory, { mode: 0o700 });
  const output = path.join(directory, 'process-inspector');
  const source = fileURLToPath(new URL('../fixtures/native/process-inspector.c', import.meta.url));
  execFileSync('/usr/bin/xcrun', ['clang', source, '-O2', '-o', output], {
    timeout: 30000,
    maxBuffer: 1024 * 1024,
    env: { PATH: '/usr/bin:/bin', HOME: paths.home, TMPDIR: paths.tmp, CLANG_MODULE_CACHE_PATH: path.join(paths.cache, 'clang') },
  });
  await chmod(output, 0o700);
  env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH = output;
  env.LILKA_HARNESS_PROCESS_INSPECTOR_SHA256 = createHash('sha256')
    .update(await readFile(output))
    .digest('hex');
}
