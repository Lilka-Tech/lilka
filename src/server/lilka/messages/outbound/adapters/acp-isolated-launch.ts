import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { ISOLATED_KIRO_AGENT_NAME, isolatedAcpExecutableFingerprint } from '@/server/shared/helpers/acp-executable-identity.helper';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

/** Credentials enter a disposable provider profile, never a report or model prompt.
 * Copy auth only: Kiro's original database also contains private conversations. */
export function createIsolatedKiroHome(scope: string, sourceHome: string, copyAuthentication = true): string {
  const home = join(scope, 'provider-home');
  try {
    const destination = join(home, 'Library', 'Application Support', 'kiro-cli');
    mkdirSync(destination, { recursive: true, mode: 0o700 });
    const source = join(sourceHome, 'Library', 'Application Support', 'kiro-cli');
    const database = join(source, 'data.sqlite3');
    if (copyAuthentication && existsSync(database)) {
      if (!lstatSync(database).isFile() || lstatSync(database).isSymbolicLink()) throw new Error('Isolated ACP authentication profile unavailable');
      const sqlLiteral = (value: string) => "'" + value.replaceAll("'", "''") + "'";
      const uri = `file:${database}?mode=ro`;
      try {
        const schema = execFileSync(
          '/usr/bin/sqlite3',
          [
            uri,
            "SELECT sql || ';' FROM sqlite_master WHERE type IN ('table','index') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END,name",
          ],
          {
            encoding: 'utf8',
            timeout: 3000,
            maxBuffer: 1024 * 1024,
            stdio: ['pipe', 'pipe', 'pipe'],
          },
        );
        const attach = `ATTACH DATABASE ${sqlLiteral(uri)} AS original;`;
        const sql = `${schema}\n${attach}\nINSERT INTO auth_kv SELECT * FROM original.auth_kv; INSERT INTO migrations SELECT * FROM original.migrations; INSERT INTO state SELECT * FROM original.state WHERE key IN ('api.codewhisperer.profile','auth.idc.region','auth.idc.start-url'); DETACH DATABASE original;`;
        execFileSync('/usr/bin/sqlite3', [join(destination, 'data.sqlite3')], {
          input: sql,
          timeout: 3000,
          maxBuffer: 1024,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch {
        throw new Error('Isolated ACP authentication bootstrap failed');
      }
    }
    // Executable runtime artifacts only; no history, settings, steering or MCP configuration.
    for (const name of ['bun', 'tui.js']) {
      const path = join(source, name);
      if (existsSync(path)) {
        if (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink() || (name === 'bun' && (lstatSync(path).mode & 0o111) === 0))
          throw new Error('Isolated ACP runtime artifact unavailable');
        copyFileSync(path, join(destination, name));
      }
    }
    return home;
  } catch (error) {
    rmSync(home, { recursive: true, force: true });
    throw error;
  }
}

export function prepareIsolatedAcpLaunch(command: string, args: string[], configuredEnv: NodeJS.ProcessEnv, cwd: string, publicationToolName?: string) {
  if (process.platform !== 'darwin') throw new Error('Isolated ACP process sandbox unavailable on this platform');
  const scope = realpathSync(cwd);
  const temporaryRoot = realpathSync(tmpdir());
  const ownership = lstatSync(scope);
  if ((typeof process.getuid === 'function' && ownership.uid !== process.getuid()) || (ownership.mode & 0o077) !== 0)
    throw new Error('Isolated ACP requires a private owned directory');
  if (dirname(scope) !== temporaryRoot || !basename(scope).startsWith('lilka-memory-evaluation-') || lstatSync(cwd).isSymbolicLink())
    throw new Error('Isolated ACP requires its owned temporary evaluation directory');
  const rejectLinks = (path: string): void => {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error('Isolated ACP refuses linked evaluation files');
    if (stat.isDirectory()) for (const name of readdirSync(path)) rejectLinks(join(path, name));
  };
  rejectLinks(scope);
  const executableIdentity = isolatedAcpExecutableFingerprint(command);
  const resolvedCommand = executableIdentity.configuredPath;
  const isKiro = basename(resolvedCommand) === 'kiro-cli';
  if (isKiro && ['HOME', 'KIRO_HOME', 'KIRO_DATA_DIR', 'KIRO_TEST_DB_PATH'].some((key) => configuredEnv[key]))
    throw new Error('Custom Kiro authentication roots require an explicit isolation mapping');
  if (isKiro) assertIsolatedKiroAcpArguments(args);
  if (publicationToolName && !/^[a-z][a-z0-9_]{0,63}$/.test(publicationToolName)) throw new Error('Invalid isolated publication tool');
  const effectiveArgs = isKiro && publicationToolName ? [...args, '--agent', ISOLATED_KIRO_AGENT_NAME] : args;
  const effectiveCommand = executableIdentity.effectivePath;
  const runtime = realpathSync(process.execPath);
  const home = isKiro ? createIsolatedKiroHome(scope, homedir(), !configuredEnv.KIRO_API_KEY) : join(scope, 'provider-home');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  try {
    if (isKiro && publicationToolName) {
      const publisher = `@lilka-publication/${publicationToolName}`;
      const agents = join(home, '.kiro', 'agents');
      mkdirSync(agents, { recursive: true, mode: 0o700 });
      writeFileSync(
        join(agents, 'lilka-memory-evaluation.json'),
        JSON.stringify({
          name: ISOLATED_KIRO_AGENT_NAME,
          description: 'Server-owned structured publication evaluator',
          tools: [publisher],
          allowedTools: [publisher],
          resources: [],
          hooks: {},
          includeMcpJson: false,
          includePowers: false,
        }),
        { flag: 'wx', mode: 0o600 },
      );
    }
    const installRoot = dirname(resolvedCommand).endsWith('/Contents/MacOS') ? dirname(dirname(resolvedCommand)) : dirname(resolvedCommand);
    const allowedInstallRoots = ['/Applications/', '/opt/', '/usr/', join(resolveLilkaDataDirectory(), 'acp') + '/', join(homedir(), '.local', 'lib') + '/'];
    const installationRead = allowedInstallRoots.some((prefix) => installRoot.startsWith(prefix)) ? [installRoot] : [];
    const runtimeDirectory = dirname(runtime);
    const runtimeRead = runtimeDirectory !== homedir() && runtimeDirectory !== '/' && runtimeDirectory !== tmpdir() ? [runtimeDirectory] : [];
    const paths = [scope, ...installationRead, ...runtimeRead, '/usr', '/bin', '/System', '/Library', '/dev', '/private/var/db', '/private/etc'];
    const literal = (value: string) => JSON.stringify(value);
    const executables = [effectiveCommand, runtime, join(home, 'Library', 'Application Support', 'kiro-cli', 'bun')];
    const profile = [
      '(version 1)',
      '(allow default)',
      `(deny file-write* (require-not (require-any (subpath ${literal(scope)}) (literal "/dev/null"))))`,
      `(deny file-read-data (require-not (require-any (literal "/") (literal ${literal(resolvedCommand)}) (literal ${literal(effectiveCommand)}) ${paths.map((path) => `(subpath ${literal(path)})`).join(' ')})))`,
      `(deny process-exec (require-not (require-any ${executables.map((path) => `(literal ${literal(path)})`).join(' ')})))`,
    ].join(' ');
    return {
      command: '/usr/bin/sandbox-exec',
      args: ['-p', profile, effectiveCommand, ...effectiveArgs],
      cwd: scope,
      env: {
        ...configuredEnv,
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        LANG: process.env.LANG ?? 'en_US.UTF-8',
        HOME: home,
        TMPDIR: scope,
        ...(basename(resolvedCommand) === 'kiro-cli'
          ? {
              KIRO_DATA_DIR: join(home, 'Library', 'Application Support', 'kiro-cli'),
              KIRO_HOME: join(home, '.kiro'),
            }
          : {}),
      },
      cleanup: () => rmSync(home, { recursive: true, force: true }),
    };
  } catch (error) {
    rmSync(home, { recursive: true, force: true });
    throw error;
  }
}

/** Only ACP invocation options whose semantics are shared by the installed companion. */
function assertIsolatedKiroAcpArguments(args: string[]): void {
  if (args[0] !== 'acp') throw new Error('Isolated Kiro requires an ACP invocation');
  for (let i = 1; i < args.length; i++) {
    const [option, inline] = args[i].split('=', 2);
    if (!['--model', '--effort', '--agent-engine'].includes(option)) throw new Error('Unsupported isolated Kiro ACP option');
    const value = inline ?? args[++i];
    if (!value || value.length > 200 || !/^[a-zA-Z0-9._:/-]+$/.test(value) || value.startsWith('-')) throw new Error('Invalid isolated Kiro ACP option value');
    if (option === '--agent-engine' && !['v1', 'v2', 'v3'].includes(value)) throw new Error('Invalid isolated Kiro agent engine');
  }
}
