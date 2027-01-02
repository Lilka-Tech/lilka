import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { extractTier2Invocation, formatCliHelp, parseCliArgs, type Tier2ManageCommand } from './args';
import { CLI_EXIT_CODES, type CliCommandHandler, CliError, type CliGlobalOptions, type CliIo, type ParsedCliCommand } from './types';

/**
 * Extension hook for Tier 2 CLI subcommands (e.g., `projects`, `agents`,
 * `lines`, `models`, `providers`, `skills`, `mcps`, `acps`, `serve`, `doctor`, `chat`).
 */
const registeredSubcommands = new Map<string, CliCommandHandler>();

export function registerCliCommand(name: string, handler: CliCommandHandler): void {
  registeredSubcommands.set(name.trim().toLowerCase(), handler);
}

function readTrimmedVersionField(parsed: { version?: unknown }): string | null {
  const version = parsed.version;
  if (typeof version !== 'string') return null;
  const trimmed = version.trim();
  return trimmed || null;
}

function extractVersionString(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object') return null;
  return readTrimmedVersionField(parsed as { version?: unknown });
}

function readPackageJsonVersion(candidatePath: string): string | null {
  if (!existsSync(candidatePath)) return null;
  try {
    return extractVersionString(JSON.parse(readFileSync(candidatePath, 'utf8')));
  } catch {
    return null;
  }
}

function readCliVersion(): string {
  const envVersion = process.env.LILKA_APP_VERSION?.trim();
  if (envVersion) return envVersion;
  const candidates = [resolve(__dirname, '../package.json'), resolve(__dirname, '../../package.json')];
  for (const candidate of candidates) {
    const version = readPackageJsonVersion(candidate);
    if (version) return version;
  }
  return '0.2.0';
}

function resolveBundledHarnessNativePath(): string | null {
  const moduleDir = __dirname;
  const candidates = [resolve(moduleDir, '../native/harness-fs.node'), resolve(moduleDir, '../../output/native/harness-fs/harness-fs.node')];
  return candidates.find(existsSync) ?? null;
}

function canonicalOrResolved(targetPath: string): string {
  try {
    return realpathSync(targetPath);
  } catch {
    return resolve(targetPath);
  }
}

function isCliEntrypoint(): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  return canonicalOrResolved(invoked) === canonicalOrResolved(__filename);
}

interface EnvIsolationHandle {
  ephemeralDir: string | null;
  restoreEnv(): void;
}

const CLI_ISOLATED_ENV_KEYS = [
  'LILKA_HEADLESS',
  'LILKA_DISABLE_BACKGROUND_MODEL_SYNC',
  'LILKA_CLI_ALLOW_ANY_WORKSPACE',
  'LILKA_DISABLE_DEFAULT_HOOKS',
  'LILKA_CLI_UNRESTRICTED_FS',
  'LILKA_DATA_DIR',
  'LILKA_DATABASE_PATH',
  'LILKA_AGENTS_HOME',
  'LILKA_MEMORY_USER_ROOT',
  'LILKA_MEMORY_PROJECT_ROOT',
  'LILKA_LOG_LEVEL',
  'LILKA_COMPACT_LOGS',
  'LILKA_HARNESS_FS_PATH',
] as const;

const MACHINE_OUTPUT_MODES = new Set(['json', 'ndjson']);

function captureEnvSnapshot(): Map<string, string | undefined> {
  const previous = new Map<string, string | undefined>();
  for (const key of CLI_ISOLATED_ENV_KEYS) {
    previous.set(key, process.env[key]);
  }
  return previous;
}

function restoreEnvSnapshot(previous: Map<string, string | undefined>): void {
  for (const [key, value] of previous.entries()) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function configureEphemeralEnvPaths(): Promise<string> {
  const ephemeralDir = await mkdtemp(join(tmpdir(), 'lilka-cli-'));
  process.env.LILKA_DATA_DIR = join(ephemeralDir, 'data');
  process.env.LILKA_DATABASE_PATH = join(ephemeralDir, 'data', 'lilka.db');
  process.env.LILKA_AGENTS_HOME = join(ephemeralDir, 'agents');
  process.env.LILKA_MEMORY_USER_ROOT = join(ephemeralDir, 'memory', 'users');
  process.env.LILKA_MEMORY_PROJECT_ROOT = join(ephemeralDir, 'memory', 'projects');
  return ephemeralDir;
}

function applyDirectoryEnvOverrides(global: CliGlobalOptions): void {
  if (global.dataDir) {
    process.env.LILKA_DATA_DIR = global.dataDir;
    process.env.LILKA_DATABASE_PATH = join(global.dataDir, 'lilka.db');
  }
  if (global.agentsHome) {
    process.env.LILKA_AGENTS_HOME = global.agentsHome;
  }
}

function applyCliBehaviorEnvFlags(global: CliGlobalOptions): void {
  process.env.LILKA_HEADLESS = 'true';
  process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
  process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE = 'true';
  process.env.LILKA_COMPACT_LOGS = 'true';

  if (global.noHooks) process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
  if (global.unrestrictedFs) process.env.LILKA_CLI_UNRESTRICTED_FS = 'true';
}

function ensureHarnessNativeEnv(): void {
  if (process.env.LILKA_HARNESS_FS_PATH?.trim()) return;
  const nativePath = resolveBundledHarnessNativePath();
  if (nativePath) process.env.LILKA_HARNESS_FS_PATH = nativePath;
}

function applyCliLogLevelEnv(global: CliGlobalOptions): void {
  const forceSilent = global.quiet || MACHINE_OUTPUT_MODES.has(global.output);
  if (forceSilent || !process.env.LILKA_LOG_LEVEL) {
    process.env.LILKA_LOG_LEVEL = 'silent';
  }
}

async function applyCliEnvIsolation(global: CliGlobalOptions): Promise<EnvIsolationHandle> {
  const previous = captureEnvSnapshot();
  const ephemeralDir = global.ephemeral ? await configureEphemeralEnvPaths() : null;
  applyDirectoryEnvOverrides(global);
  applyCliBehaviorEnvFlags(global);
  ensureHarnessNativeEnv();
  applyCliLogLevelEnv(global);

  return {
    ephemeralDir,
    restoreEnv() {
      restoreEnvSnapshot(previous);
    },
  };
}

function createDefaultIo(): { io: CliIo; guardStdout: (protect: boolean, quiet: boolean) => () => void } {
  const realStdoutWrite = process.stdout.write.bind(process.stdout);
  const realStderrWrite = process.stderr.write.bind(process.stderr);

  const io: CliIo = {
    stdoutWrite(chunk: string) {
      realStdoutWrite(chunk);
    },
    stderrWrite(chunk: string) {
      realStderrWrite(chunk);
    },
    stdin: process.stdin,
    env: process.env,
  };

  const guardStdout = (protect: boolean, quiet: boolean): (() => void) => {
    if (!protect) return () => undefined;
    const originalWrite = process.stdout.write;
    process.stdout.write = ((chunk: string | Uint8Array, encoding?: BufferEncoding | ((err?: Error | null) => void), cb?: (err?: Error | null) => void) => {
      if (quiet) {
        if (typeof encoding === 'function') encoding();
        else if (typeof cb === 'function') cb();
        return true;
      }
      return realStderrWrite(chunk as string, encoding as BufferEncoding, cb);
    }) as typeof process.stdout.write;
    return () => {
      process.stdout.write = originalWrite;
    };
  };

  return { io, guardStdout };
}

function createWritableFromCallback(writeFn: (chunk: string) => void): NodeJS.WritableStream {
  return new Writable({
    write(chunk, _encoding, callback) {
      writeFn(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      callback();
    },
  });
}

const MANAGE_HELP_TOPICS = new Set(['projects', 'agents', 'lines', 'models', 'providers', 'skills', 'mcps', 'acps', 'doctor']);

const TOPIC_HELP_LOADERS: Readonly<Record<string, () => Promise<string>>> = {
  serve: async () => (await import('./commands/serve.js')).formatServeHelp(),
  chat: async () => (await import('./commands/chat.js')).formatChatHelp(),
};

async function resolveTopicHelp(topic?: string): Promise<string> {
  const normalized = topic?.trim().toLowerCase();
  if (!normalized) return formatCliHelp(topic);
  const directLoader = TOPIC_HELP_LOADERS[normalized];
  if (directLoader) return directLoader();
  if (MANAGE_HELP_TOPICS.has(normalized)) {
    const { formatManageHelp } = await import('./commands/manage.js');
    return formatManageHelp(normalized as Tier2ManageCommand);
  }
  return formatCliHelp(topic);
}

const DEFAULT_CLI_GLOBAL_OPTIONS: CliGlobalOptions = {
  ephemeral: false,
  noHooks: false,
  unrestrictedFs: false,
  quiet: false,
  output: 'text',
  help: false,
  version: false,
};

function formatCliError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getCliErrorExitCode(error: unknown, fallback: number): number {
  return error instanceof CliError ? error.exitCode : fallback;
}

function reportParseError(io: CliIo, error: unknown): number {
  io.stderrWrite(`Error: ${formatCliError(error)}\n`);
  return getCliErrorExitCode(error, CLI_EXIT_CODES.configError);
}

function resolveRegisteredSubcommand(argv: string[]): CliCommandHandler | undefined {
  const firstPositional = argv.find((token) => !token.startsWith('-'));
  return firstPositional ? registeredSubcommands.get(firstPositional.toLowerCase()) : undefined;
}

function isTier2HelpRequested(tier2: NonNullable<ReturnType<typeof extractTier2Invocation>>): boolean {
  return tier2.global.help || tier2.subArgs.includes('--help') || tier2.subArgs.includes('-h');
}

function buildChatIoFromCustom(customIo?: CliIo) {
  if (!customIo) return undefined;
  return {
    stdin: customIo.stdin ?? process.stdin,
    stdout: createWritableFromCallback(customIo.stdoutWrite),
    stderr: createWritableFromCallback(customIo.stderrWrite),
    isTTY: false,
  };
}

async function dispatchTier2Command(tier2: NonNullable<ReturnType<typeof extractTier2Invocation>>, io: CliIo, customIo?: CliIo): Promise<number> {
  if (isTier2HelpRequested(tier2)) {
    io.stdoutWrite(await resolveTopicHelp(tier2.command));
    return CLI_EXIT_CODES.completed;
  }
  if (tier2.command === 'serve') {
    const { runServeCommand } = await import('./commands/serve.js');
    return runServeCommand(tier2.subArgs, tier2.global, io);
  }
  if (tier2.command === 'chat') {
    const { runChatCommand } = await import('./commands/chat.js');
    return runChatCommand(tier2.subArgs, tier2.global, buildChatIoFromCustom(customIo));
  }
  const { runManageCommand } = await import('./commands/manage.js');
  return runManageCommand(tier2.command, tier2.subArgs, tier2.global, io);
}

async function tryDispatchTier2(argv: string[], io: CliIo, customIo?: CliIo): Promise<number | null> {
  let tier2: ReturnType<typeof extractTier2Invocation>;
  try {
    tier2 = extractTier2Invocation(argv);
  } catch (error) {
    return reportParseError(io, error);
  }
  return tier2 ? dispatchTier2Command(tier2, io, customIo) : null;
}

async function resolveMetaExitCode(parsed: ParsedCliCommand, io: CliIo): Promise<number | null> {
  if (parsed.command === 'help') {
    io.stdoutWrite(await resolveTopicHelp(parsed.topic));
    return CLI_EXIT_CODES.completed;
  }
  if (parsed.command === 'version') {
    io.stdoutWrite(`${readCliVersion()}\n`);
    return CLI_EXIT_CODES.completed;
  }
  return null;
}

async function parseTier1Command(argv: string[], io: CliIo): Promise<{ parsed: ParsedCliCommand } | { exitCode: number }> {
  let parsed: ParsedCliCommand;
  try {
    parsed = parseCliArgs(argv);
  } catch (error) {
    return { exitCode: reportParseError(io, error) };
  }
  const metaExitCode = await resolveMetaExitCode(parsed, io);
  return metaExitCode !== null ? { exitCode: metaExitCode } : { parsed };
}

function shouldProtectMachineStdout(globalOptions: CliGlobalOptions, customIo?: CliIo): boolean {
  if (customIo) return false;
  return globalOptions.quiet || MACHINE_OUTPUT_MODES.has(globalOptions.output);
}

async function executeParsedRuntimeCommand(
  parsed: ParsedCliCommand,
  commandContext: { runtime: Awaited<ReturnType<typeof import('./bootstrap.js').bootstrapCliRuntime>>; io: CliIo; signal: AbortSignal },
): Promise<number> {
  if (parsed.command === 'bootstrap') {
    const { executeBootstrapCommand } = await import('./commands/bootstrap.js');
    return executeBootstrapCommand(parsed.options, commandContext);
  }
  if (parsed.command === 'run') {
    const { executeRunCommand } = await import('./commands/run.js');
    return executeRunCommand(parsed.options, commandContext);
  }
  return CLI_EXIT_CODES.configError;
}

async function executeRuntimeCommand(
  registeredHandler: CliCommandHandler | undefined,
  parsed: ParsedCliCommand | null,
  argv: string[],
  commandContext: { runtime: Awaited<ReturnType<typeof import('./bootstrap.js').bootstrapCliRuntime>>; io: CliIo; signal: AbortSignal },
): Promise<number> {
  if (registeredHandler) return registeredHandler(argv, commandContext);
  if (!parsed) return CLI_EXIT_CODES.configError;
  return executeParsedRuntimeCommand(parsed, commandContext);
}

function handleRuntimeError(error: unknown, aborted: boolean, globalOptions: CliGlobalOptions, io: CliIo): number {
  if (aborted) return CLI_EXIT_CODES.interrupted;
  if (!globalOptions.quiet) {
    io.stderrWrite(`Error: ${formatCliError(error)}\n`);
  }
  return getCliErrorExitCode(error, CLI_EXIT_CODES.executionError);
}

async function teardownCliRuntime(
  runtime: Awaited<ReturnType<typeof import('./bootstrap.js').bootstrapCliRuntime>> | null,
  ephemeralDir: string | null,
): Promise<void> {
  if (runtime) {
    await runtime.close().catch(() => undefined);
    return;
  }
  if (ephemeralDir) {
    await rm(ephemeralDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function runWithBootstrappedRuntime(
  argv: string[],
  registeredHandler: CliCommandHandler | undefined,
  parsed: ParsedCliCommand | null,
  io: CliIo,
  guardStdout: (protect: boolean, quiet: boolean) => () => void,
  customIo?: CliIo,
): Promise<number> {
  const globalOptions = parsed?.global ?? DEFAULT_CLI_GLOBAL_OPTIONS;
  const restoreStdout = guardStdout(shouldProtectMachineStdout(globalOptions, customIo), globalOptions.quiet);
  const envHandle = await applyCliEnvIsolation(globalOptions);

  const abortController = new AbortController();
  const onSignal = () => abortController.abort();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  let runtime: Awaited<ReturnType<typeof import('./bootstrap.js').bootstrapCliRuntime>> | null = null;
  try {
    // Dynamic imports happen strictly AFTER env isolation so TypeORM, Pino,
    // and DotAgents paths resolve against the configured CLI directories.
    const { bootstrapCliRuntime } = await import('./bootstrap.js');
    runtime = await bootstrapCliRuntime({ ephemeralDir: envHandle.ephemeralDir });
    return await executeRuntimeCommand(registeredHandler, parsed, argv, { runtime, io, signal: abortController.signal });
  } catch (error) {
    return handleRuntimeError(error, abortController.signal.aborted, globalOptions, io);
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await teardownCliRuntime(runtime, envHandle.ephemeralDir);
    envHandle.restoreEnv();
    restoreStdout();
  }
}

async function runUnregisteredCliInvocation(
  argv: string[],
  io: CliIo,
  guardStdout: (protect: boolean, quiet: boolean) => () => void,
  customIo?: CliIo,
): Promise<number> {
  const tier2ExitCode = await tryDispatchTier2(argv, io, customIo);
  if (tier2ExitCode !== null) return tier2ExitCode;

  const tier1Result = await parseTier1Command(argv, io);
  if ('exitCode' in tier1Result) return tier1Result.exitCode;

  return runWithBootstrappedRuntime(argv, undefined, tier1Result.parsed, io, guardStdout, customIo);
}

export async function runCli(argv: string[], customIo?: CliIo): Promise<number> {
  const { io: defaultIo, guardStdout } = createDefaultIo();
  const io = customIo ?? defaultIo;
  if (argv[0] === 'import-memory') {
    const { executeImportMemoryCommand } = await import('./commands/import-memory.js');
    return executeImportMemoryCommand(argv.slice(1), io);
  }
  if (argv[0] === 'meetings') {
    const { executeMeetingsCommand } = await import('./commands/meetings.js');
    return executeMeetingsCommand(argv.slice(1), io);
  }
  const registeredHandler = resolveRegisteredSubcommand(argv);

  if (registeredHandler) {
    return runWithBootstrappedRuntime(argv, registeredHandler, null, io, guardStdout, customIo);
  }
  return runUnregisteredCliInvocation(argv, io, guardStdout, customIo);
}

if (isCliEntrypoint()) {
  void runCli(process.argv.slice(2))
    .then((exitCode) => {
      process.exit(exitCode);
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(CLI_EXIT_CODES.executionError);
    });
}
