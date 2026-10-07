import { existsSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Legacy isolation probe retained for platform security tests; native memory never launches a provider.
type InstalledMemoryRuntime = { command: string; installRoot: string };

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
  const providerCommand = runtime.command;
  const providerArgs = args;
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: scope, TMPDIR: scope, PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1' };
  if (process.platform === 'linux') {
    const candidates = [
      resolve(dirname(process.execPath), '../native/memory-sandbox'),
      resolve(__dirname, '../../../../../../output/native/harness-fs/memory-sandbox'),
    ];
    const command = candidates.find(existsSync);
    if (!command) throw new Error('Memory filesystem isolation launcher is missing. Run bun run build:harness-fs or reinstall the desktop application.');
    const readable = new Set([installRoot, ...['/usr', '/bin', '/lib', '/lib64', '/etc', '/dev'].filter(existsSync).map((path) => realpathSync(path))]);
    return { command, args: [scope, String(readable.size), ...readable, '--', providerCommand, ...providerArgs], cwd: scope, env };
  }
  const readable = [scope, installRoot, '/usr', '/bin', '/System', '/Library', '/dev', '/private/var/db', '/private/etc'];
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
