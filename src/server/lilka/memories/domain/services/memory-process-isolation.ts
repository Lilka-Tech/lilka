import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { InstalledMemoryRuntime } from './memory-runtime-install.service';
import { MEM_PALACE_EMBEDDING_ASSET, MEM_PALACE_EMBEDDING_BOOTSTRAP } from './mempalace-embedding-bootstrap';

function macSystemPath(path: string): string {
  const absolute = resolve(path);
  const alias = ['/var', '/tmp', '/etc'].find((prefix) => absolute === prefix || absolute.startsWith(`${prefix}/`));
  return alias ? `/private${absolute}` : absolute;
}

/** The scope path must not be realpathed here: that could bless a replacement symlink. */
export function isolateMemoryProcess(
  runtime: InstalledMemoryRuntime,
  dataDir: string,
  args: string[],
): {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
} {
  if (process.platform !== 'darwin' && process.platform !== 'linux')
    throw new Error(`Memory process filesystem isolation is unavailable on ${process.platform}; execution was blocked.`);
  const scope = process.platform === 'darwin' ? macSystemPath(dataDir) : resolve(dataDir);
  const installRoot = realpathSync(runtime.installRoot);
  const providerCommand = runtime.backend === 'investigative' ? join(installRoot, 'bin/python') : runtime.command;
  const providerArgs =
    runtime.backend === 'investigative'
      ? ['-c', MEM_PALACE_EMBEDDING_BOOTSTRAP, join(installRoot, MEM_PALACE_EMBEDDING_ASSET.directory), runtime.command, ...args]
      : args;
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: scope, TMPDIR: scope, PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1' };
  if (process.platform === 'linux') {
    const candidates = [
      resolve(dirname(process.execPath), '../native/memory-sandbox'),
      resolve(__dirname, '../../../../../../output/native/harness-fs/memory-sandbox'),
    ];
    const command = candidates.find(existsSync);
    if (!command) throw new Error('Memory filesystem isolation launcher is missing. Run bun run build:harness-fs or reinstall the desktop application.');
    const readable = new Set([installRoot, ...['/usr', '/bin', '/lib', '/lib64', '/etc', '/dev'].filter(existsSync).map((path) => realpathSync(path))]);
    if (runtime.backend === 'investigative') readable.add(dirname(dirname(realpathSync(join(installRoot, 'bin/python')))));
    return { command, args: [scope, String(readable.size), ...readable, '--', providerCommand, ...providerArgs], cwd: scope, env };
  }
  const readable = [scope, installRoot, '/usr', '/bin', '/System', '/Library', '/dev', '/private/var/db', '/private/etc'];
  if (runtime.backend === 'investigative') {
    // uv venvs reference a separate immutable Python installation and stdlib.
    readable.push(dirname(dirname(realpathSync(join(installRoot, 'bin/python')))));
  }
  const literal = (value: string) => JSON.stringify(value);
  const profile = [
    '(version 1)',
    '(allow default)',
    `(deny file-write* (require-not (subpath ${literal(scope)})))`,
    `(deny file-read-data (require-not (require-any (literal "/") ${readable.map((path) => `(subpath ${literal(path)})`).join(' ')})))`,
  ].join(' ');
  return {
    command: '/usr/bin/sandbox-exec',
    args: ['-p', profile, providerCommand, ...providerArgs],
    cwd: scope,
    env,
  };
}
