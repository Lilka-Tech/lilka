import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const root = path.resolve(import.meta.dir, '../../..');
const project = process.env.LILKA_SHARING_PROJECT ?? 'lilka-sharing-e2e';
if (!/^[a-z0-9][a-z0-9_-]*$/.test(project)) throw new Error('LILKA_SHARING_PROJECT must be a lowercase Docker Compose project name');
export const report = path.join(root, 'reports', project === 'lilka-sharing-e2e' ? 'sharing' : `sharing-${project}`);
export const composeArgs = ['compose', '-p', project, '-f', path.join(import.meta.dir, 'compose.yml')];
export async function docker(args, { input, capture = false, allowFailure = false } = {}) {
  const child = spawn('docker', args, { cwd: root, stdio: ['pipe', capture ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit'] });
  let output = '';
  let error = '';
  child.stdout?.on('data', (data) => {
    output += data;
  });
  child.stderr?.on('data', (data) => {
    error += data;
  });
  child.stdin.end(input);
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (code !== 0 && !allowFailure) throw new Error(`docker ${args.join(' ')} exited ${code}\n${output}\n${error}`);
  return { code, output, error };
}
export async function compose(args, options) {
  // Recreating a container removes its old stdout log. Preserve it before the
  // lifecycle operation so a later failure still includes the preceding run.
  if (['stop', 'kill'].includes(args[0]) || (args[0] === 'up' && args.includes('--force-recreate'))) {
    await mkdir(path.join(report, 'lifecycle'), { recursive: true });
    const logs = await docker([...composeArgs, 'logs', '--no-color', '--timestamps'], { capture: true, allowFailure: true });
    await writeFile(path.join(report, 'lifecycle', `${Date.now()}-${args[0]}.log`), logs.output + logs.error);
  }
  return docker([...composeArgs, ...args], options);
}

export async function withSharedSyncBarrier(operation) {
  const child = spawn('docker', [...composeArgs, 'exec', '-T', 'lilka-a', 'bun', 'test/e2e/sharing/lock-barrier.ts'], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  let error = '';
  const exited = new Promise((resolve) => {
    child.once('exit', resolve);
    child.once('error', () => resolve(-1));
  });
  child.stdin.on('error', () => undefined);
  const ready = new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error(`Shared lock barrier timed out: ${output}\n${error}`)), 20_000);
    child.stdout.on('data', (data) => {
      output += data;
      if (output.includes('SHARING_LOCK_READY')) {
        clearTimeout(deadline);
        resolve();
      }
    });
    child.stderr.on('data', (data) => {
      error += data;
    });
    child.once('error', (cause) => {
      clearTimeout(deadline);
      reject(cause);
    });
    child.once('exit', (code) => {
      clearTimeout(deadline);
      reject(new Error(`Shared lock barrier exited ${code}: ${output}\n${error}`));
    });
  });
  let result;
  let code;
  try {
    await ready;
    result = await operation();
  } finally {
    child.stdin.end();
    code = await exited;
  }
  if (code !== 0) throw new Error(`Shared lock barrier exited ${code}: ${output}\n${error}`);
  return result;
}
export async function diagnostics() {
  await mkdir(report, { recursive: true });
  for (const [name, args] of [
    ['containers', ['ps', '-a', '--format', 'json']],
    ['logs', ['logs', '--no-color', '--timestamps']],
  ]) {
    const result = await compose(args, { capture: true, allowFailure: true });
    await writeFile(path.join(report, `${name}.log`), result.output + result.error);
  }
  const ids = (await compose(['ps', '-aq'], { capture: true })).output.trim().split(/\s+/).filter(Boolean);
  if (ids.length) await writeFile(path.join(report, 'inspect.json'), (await docker(['inspect', ...ids], { capture: true })).output);
}
