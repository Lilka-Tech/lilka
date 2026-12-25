import { Database } from 'bun:sqlite';
import { accessSync, existsSync, constants as fsConstants } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { discoverRunningDaemon } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, type CliGlobalOptions, type CliIo } from '../../types';
import { formatTable, isJsonOutput, type ManageCommandOptions, parseScopedArgs, writeJson } from './shared';

const DOCTOR_PROVIDER_ENV_VARS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY'] as const;

const STATUS_LABELS: Readonly<Record<DoctorCheckResult['status'], string>> = {
  pass: 'PASS',
  warn: 'WARN',
  fail: 'FAIL',
};

interface DoctorCheckResult {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  fatal: boolean;
  detail: string;
  meta?: Record<string, unknown>;
}

interface NodeSqliteDb {
  get(sql: string, cb: (err: Error | null, row?: Record<string, unknown>) => void): void;
  loadExtension(file: string, cb: (err: Error | null) => void): void;
  close(cb?: (err: Error | null) => void): void;
}

type Sqlite3DatabaseCtor = new (filename: string, cb?: (err: Error | null) => void) => NodeSqliteDb;

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function loadSqlite3Constructor(): Sqlite3DatabaseCtor {
  const req = createRequire(resolve(__dirname, 'package.json'));
  const loaded = req('sqlite3') as Record<string, unknown>;
  if (typeof loaded.Database !== 'function') {
    throw new Error('sqlite3 module missing Database constructor');
  }
  return loaded.Database as Sqlite3DatabaseCtor;
}

function openMemorySqlite3(Ctor: Sqlite3DatabaseCtor): Promise<NodeSqliteDb> {
  return new Promise<NodeSqliteDb>((resolveDb, rejectDb) => {
    const instance = new Ctor(':memory:', (err) => {
      if (err) rejectDb(err);
      else resolveDb(instance);
    });
  });
}

function querySingleSqliteString(db: NodeSqliteDb, sql: string, field: string, fallback: string): Promise<string> {
  return new Promise<string>((resolveVal, rejectVal) => {
    db.get(sql, (err, row) => {
      if (err) rejectVal(err);
      else resolveVal(row && typeof row[field] === 'string' ? (row[field] as string) : fallback);
    });
  });
}

function loadSqliteExtension(db: NodeSqliteDb, loadablePath: string): Promise<void> {
  return new Promise<void>((resolveLoad, rejectLoad) => {
    db.loadExtension(loadablePath, (err) => (err ? rejectLoad(err) : resolveLoad()));
  });
}

function closeSqliteDb(db: NodeSqliteDb): Promise<void> {
  return new Promise<void>((resolveClose) => {
    db.close(() => resolveClose());
  });
}

async function probeSqliteVecOnDb(activeDb: NodeSqliteDb): Promise<DoctorCheckResult> {
  try {
    const sqliteVec = await import('sqlite-vec');
    const loadablePath = sqliteVec.getLoadablePath();
    if (!existsSync(loadablePath)) throw new Error(`loadable extension binary missing at ${loadablePath}`);

    await loadSqliteExtension(activeDb, loadablePath);
    const vecVersion = await querySingleSqliteString(activeDb, 'SELECT vec_version() AS version', 'version', '');
    if (!vecVersion) throw new Error('vec_version() returned empty result');

    return { name: 'sqlite-vec', status: 'pass', fatal: true, detail: `${vecVersion} (${loadablePath})`, meta: { version: vecVersion, path: loadablePath } };
  } catch (error) {
    return { name: 'sqlite-vec', status: 'fail', fatal: true, detail: `failed to load sqlite-vec: ${toErrorMessage(error)}` };
  }
}

function buildSkippedSqlitePair(sqliteDetail: string, vecDetail: string): { sqlite3: DoctorCheckResult; sqliteVec: DoctorCheckResult } {
  return {
    sqlite3: { name: 'sqlite3', status: 'fail', fatal: true, detail: sqliteDetail },
    sqliteVec: { name: 'sqlite-vec', status: 'fail', fatal: true, detail: vecDetail },
  };
}

async function openAndProbeSqlite3(databaseCtor: Sqlite3DatabaseCtor): Promise<{ activeDb: NodeSqliteDb; sqlite3: DoctorCheckResult } | null> {
  const activeDb = await openMemorySqlite3(databaseCtor);
  const sqliteVersion = await querySingleSqliteString(activeDb, 'SELECT sqlite_version() AS version', 'version', 'unknown');
  return {
    activeDb,
    sqlite3: { name: 'sqlite3', status: 'pass', fatal: true, detail: `v${sqliteVersion}`, meta: { version: sqliteVersion } },
  };
}

async function checkSqlite3AndVec(): Promise<{ sqlite3: DoctorCheckResult; sqliteVec: DoctorCheckResult }> {
  let databaseCtor: Sqlite3DatabaseCtor;
  try {
    databaseCtor = loadSqlite3Constructor();
  } catch (error) {
    return buildSkippedSqlitePair(`failed to load sqlite3: ${toErrorMessage(error)}`, 'skipped because sqlite3 is unavailable');
  }

  let opened: { activeDb: NodeSqliteDb; sqlite3: DoctorCheckResult } | null;
  try {
    opened = await openAndProbeSqlite3(databaseCtor);
  } catch (error) {
    return buildSkippedSqlitePair(`sqlite3 probe failed: ${toErrorMessage(error)}`, 'skipped because sqlite3 probe failed');
  }
  if (!opened) return buildSkippedSqlitePair('sqlite3 probe failed', 'skipped because sqlite3 probe failed');

  try {
    const sqliteVec = await probeSqliteVecOnDb(opened.activeDb);
    return { sqlite3: opened.sqlite3, sqliteVec };
  } finally {
    await closeSqliteDb(opened.activeDb);
  }
}

function collectHarnessFsCandidates(env: NodeJS.ProcessEnv): string[] {
  const overridePath = env.LILKA_HARNESS_FS_PATH ? env.LILKA_HARNESS_FS_PATH.trim() : '';
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates: string[] = [];
  if (overridePath) candidates.push(resolve(overridePath));
  if (resourcesPath) candidates.push(resolve(resourcesPath, 'runtime/native/harness-fs.node'));
  candidates.push(
    resolve(dirname(process.execPath), '../native/harness-fs.node'),
    resolve(__dirname, '../native/harness-fs.node'),
    resolve(__dirname, '../../native/harness-fs.node'),
    resolve(__dirname, '../../../native/harness-fs.node'),
    resolve(__dirname, '../../../output/native/harness-fs/harness-fs.node'),
    resolve(__dirname, '../../../../output/native/harness-fs/harness-fs.node'),
    resolve(process.cwd(), 'output/native/harness-fs/harness-fs.node'),
  );
  return candidates;
}

function checkHarnessFs(env: NodeJS.ProcessEnv): DoctorCheckResult {
  const candidates = collectHarnessFsCandidates(env);
  const found = candidates.find(existsSync);
  if (!found) {
    return {
      name: 'harness-fs',
      status: 'fail',
      fatal: true,
      detail: 'harness-fs.node not found (run "bun run build:harness-fs")',
      meta: { searched: candidates },
    };
  }

  try {
    const req = createRequire(resolve(__dirname, 'package.json'));
    const loaded = req(found) as { harnessIo?: unknown };
    if (typeof loaded.harnessIo !== 'function') throw new Error('native module missing harnessIo export');
    return { name: 'harness-fs', status: 'pass', fatal: true, detail: found, meta: { path: found } };
  } catch (error) {
    return { name: 'harness-fs', status: 'fail', fatal: true, detail: `failed to load ${found}: ${toErrorMessage(error)}`, meta: { path: found } };
  }
}

async function checkGit(): Promise<DoctorCheckResult> {
  try {
    const proc = Bun.spawn(['git', '--version'], { stdout: 'pipe', stderr: 'pipe' });
    const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    const version = stdout.trim();
    if (exitCode === 0 && version) {
      return { name: 'git', status: 'pass', fatal: false, detail: version, meta: { version } };
    }
    return { name: 'git', status: 'warn', fatal: false, detail: `git exited with code ${exitCode}` };
  } catch (error) {
    return { name: 'git', status: 'warn', fatal: false, detail: `git unavailable: ${toErrorMessage(error)}` };
  }
}

function resolveShellPath(env: NodeJS.ProcessEnv): string {
  const raw = process.platform === 'win32' ? (env.ComSpec ?? env.SHELL) : env.SHELL;
  return raw ? raw.trim() : '';
}

function checkShell(env: NodeJS.ProcessEnv): DoctorCheckResult {
  const shellPath = resolveShellPath(env);
  if (!shellPath) {
    return { name: 'shell', status: 'warn', fatal: false, detail: 'SHELL environment variable is not set' };
  }
  if (!existsSync(shellPath)) {
    return { name: 'shell', status: 'warn', fatal: false, detail: `${shellPath} (not found on disk)`, meta: { shell: shellPath } };
  }
  return { name: 'shell', status: 'pass', fatal: false, detail: shellPath, meta: { shell: shellPath } };
}

function runSqliteQuickCheck(databasePath: string, readonly: boolean): string {
  const db = readonly ? new Database(databasePath, { readonly: true }) : new Database(databasePath);
  try {
    const row = db.query('PRAGMA quick_check').get() as Record<string, unknown> | null;
    return row && typeof row.quick_check === 'string' ? row.quick_check : 'unknown';
  } finally {
    db.close();
  }
}

function checkExistingSqliteDatabase(dataDir: string, databasePath: string): DoctorCheckResult {
  const quickCheck = runSqliteQuickCheck(databasePath, true);
  if (quickCheck !== 'ok') {
    return {
      name: 'dataDir',
      status: 'fail',
      fatal: true,
      detail: `${databasePath} PRAGMA quick_check failed: ${quickCheck}`,
      meta: { dataDir, databasePath, quickCheck },
    };
  }
  return { name: 'dataDir', status: 'pass', fatal: true, detail: `${databasePath} (quick_check: ok)`, meta: { dataDir, databasePath, quickCheck } };
}

function checkEphemeralSqliteDatabase(databasePath: string): DoctorCheckResult {
  const quickCheck = runSqliteQuickCheck(databasePath, false);
  return {
    name: 'dataDir',
    status: quickCheck === 'ok' ? 'pass' : 'fail',
    fatal: true,
    detail: `ephemeral SQLite probe ok (quick_check: ${quickCheck})`,
    meta: { ephemeral: true, quickCheck },
  };
}

function checkWritableDataDir(dataDir: string, databasePath: string): DoctorCheckResult {
  let checkTarget = dataDir;
  while (!existsSync(checkTarget) && dirname(checkTarget) !== checkTarget) {
    checkTarget = dirname(checkTarget);
  }
  accessSync(checkTarget, fsConstants.R_OK | fsConstants.W_OK);
  return {
    name: 'dataDir',
    status: 'pass',
    fatal: true,
    detail: `${dataDir} (writable; database not yet initialized)`,
    meta: { dataDir, databasePath, initialized: false },
  };
}

async function resolveDoctorDataPaths(
  global: CliGlobalOptions,
  env: NodeJS.ProcessEnv,
): Promise<{ dataDir: string; databasePath: string; tempDir: string | null }> {
  if (global.ephemeral) {
    const tempDir = await mkdtemp(join(tmpdir(), 'lilka-doctor-'));
    return { dataDir: tempDir, databasePath: join(tempDir, 'lilka.db'), tempDir };
  }
  const dataDir = global.dataDir ? resolve(global.dataDir) : resolveLilkaDataDirectory(env.LILKA_DATA_DIR);
  const envDb = env.LILKA_DATABASE_PATH ? env.LILKA_DATABASE_PATH.trim() : '';
  const databasePath = envDb ? resolve(envDb) : join(dataDir, 'lilka.db');
  return { dataDir, databasePath, tempDir: null };
}

function runDataDirProbe(global: CliGlobalOptions, dataDir: string, databasePath: string): DoctorCheckResult {
  if (existsSync(databasePath)) return checkExistingSqliteDatabase(dataDir, databasePath);
  if (global.ephemeral) return checkEphemeralSqliteDatabase(databasePath);
  return checkWritableDataDir(dataDir, databasePath);
}

async function checkDataDirAndSqlite(global: CliGlobalOptions, env: NodeJS.ProcessEnv): Promise<{ check: DoctorCheckResult; effectiveDataDir: string }> {
  let tempDir: string | null = null;
  try {
    const paths = await resolveDoctorDataPaths(global, env);
    tempDir = paths.tempDir;
    return { effectiveDataDir: paths.dataDir, check: runDataDirProbe(global, paths.dataDir, paths.databasePath) };
  } catch (error) {
    return {
      effectiveDataDir: global.dataDir ?? '',
      check: { name: 'dataDir', status: 'fail', fatal: true, detail: `storage check failed: ${toErrorMessage(error)}` },
    };
  } finally {
    if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function checkBunRuntime(): DoctorCheckResult {
  const bunVersion = typeof Bun !== 'undefined' && Bun.version ? Bun.version : (process.versions.bun ?? null);
  if (bunVersion) {
    return { name: 'bun', status: 'pass', fatal: true, detail: `v${bunVersion}`, meta: { version: bunVersion } };
  }
  return { name: 'bun', status: 'fail', fatal: true, detail: 'Bun runtime not detected' };
}

async function checkDaemonStatus(
  global: CliGlobalOptions,
  effectiveDataDir: string,
  options: ManageCommandOptions,
  env: NodeJS.ProcessEnv,
): Promise<DoctorCheckResult> {
  if (global.ephemeral) {
    return { name: 'daemon', status: 'warn', fatal: false, detail: 'skipped in ephemeral mode' };
  }
  try {
    const discovered = await discoverRunningDaemon(effectiveDataDir || global.dataDir, { endpointFile: options.endpointFile, env });
    if (discovered) {
      return {
        name: 'daemon',
        status: 'pass',
        fatal: false,
        detail: `running at ${discovered.url} (pid ${discovered.pid})`,
        meta: { url: discovered.url, trpcUrl: discovered.trpcUrl, port: discovered.port, pid: discovered.pid },
      };
    }
    return { name: 'daemon', status: 'warn', fatal: false, detail: 'not running (start with "lilka serve")' };
  } catch (error) {
    return { name: 'daemon', status: 'warn', fatal: false, detail: `daemon probe error: ${toErrorMessage(error)}` };
  }
}

function checkProviderEnvVars(env: NodeJS.ProcessEnv): DoctorCheckResult {
  const detectedEnvVars = DOCTOR_PROVIDER_ENV_VARS.filter((key) => Boolean(env[key]?.trim()));
  const missingEnvVars = DOCTOR_PROVIDER_ENV_VARS.filter((key) => !env[key]?.trim());
  if (detectedEnvVars.length > 0) {
    return {
      name: 'providers',
      status: 'pass',
      fatal: false,
      detail: `detected: ${detectedEnvVars.join(', ')}`,
      meta: { detected: detectedEnvVars, missing: missingEnvVars },
    };
  }
  return {
    name: 'providers',
    status: 'warn',
    fatal: false,
    detail: `no provider API key env vars set (${DOCTOR_PROVIDER_ENV_VARS.join(', ')})`,
    meta: { detected: [], missing: missingEnvVars },
  };
}

function buildDoctorReport(checks: DoctorCheckResult[]) {
  const healthy = !checks.some((item) => item.fatal && item.status === 'fail');
  const summary = {
    pass: checks.filter((item) => item.status === 'pass').length,
    warn: checks.filter((item) => item.status === 'warn').length,
    fail: checks.filter((item) => item.status === 'fail').length,
  };
  return { schemaVersion: 1, healthy, checks, summary };
}

function writeDoctorOutput(global: CliGlobalOptions, io: CliIo, report: ReturnType<typeof buildDoctorReport>): void {
  if (isJsonOutput(global)) {
    writeJson(io, report);
    return;
  }
  const table = formatTable(
    ['CHECK', 'STATUS', 'DETAIL'],
    report.checks.map((item) => [item.name, STATUS_LABELS[item.status], item.detail]),
  );
  const healthLabel = report.healthy ? 'healthy' : 'unhealthy';
  io.stdoutWrite(`${table}\n\nSummary: ${report.summary.pass} passed, ${report.summary.warn} warnings, ${report.summary.fail} failed (${healthLabel})\n`);
}

export async function handleDoctor(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  parseScopedArgs(subArgs, {});
  const env = io.env ?? process.env;

  const [{ sqlite3, sqliteVec }, gitCheck, dataDirProbe] = await Promise.all([checkSqlite3AndVec(), checkGit(), checkDataDirAndSqlite(global, env)]);
  const daemonCheck = await checkDaemonStatus(global, dataDirProbe.effectiveDataDir, options, env);

  const checks: DoctorCheckResult[] = [
    checkBunRuntime(),
    sqlite3,
    sqliteVec,
    checkHarnessFs(env),
    gitCheck,
    checkShell(env),
    dataDirProbe.check,
    daemonCheck,
    checkProviderEnvVars(env),
  ];

  const report = buildDoctorReport(checks);
  writeDoctorOutput(global, io, report);
  return report.healthy ? CLI_EXIT_CODES.completed : CLI_EXIT_CODES.executionError;
}
