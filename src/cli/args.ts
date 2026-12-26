import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  type CliBootstrapOptions,
  CliConfigError,
  type CliGlobalOptions,
  type CliOutputMode,
  type CliProviderOptions,
  type CliRunOptions,
  type ParsedCliCommand,
} from './types';

const VALID_OUTPUT_MODES = new Set<CliOutputMode>(['text', 'json', 'ndjson']);

const CLI_OPTIONS_SPEC = {
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
  output: { type: 'string', short: 'o' },
  quiet: { type: 'boolean', short: 'q', default: false },
  ephemeral: { type: 'boolean', default: false },
  'no-hooks': { type: 'boolean', default: false },
  'unrestricted-fs': { type: 'boolean', default: false },
  'data-dir': { type: 'string' },
  'agents-home': { type: 'string' },
  provider: { type: 'string' },
  model: { type: 'string' },
  'base-url': { type: 'string' },
  'api-key-env': { type: 'string' },
  'api-key': { type: 'string' },
  cwd: { type: 'string' },
  agent: { type: 'string' },
  line: { type: 'string' },
  prompt: { type: 'string', short: 'p' },
  'prompt-file': { type: 'string' },
  'skills-dir': { type: 'string' },
  'trace-out': { type: 'string' },
  timeout: { type: 'string' },
} as const;

function parseOutputMode(raw: string | undefined): CliOutputMode {
  if (raw === undefined) return 'text';
  const normalized = raw.trim().toLowerCase() as CliOutputMode;
  if (!VALID_OUTPUT_MODES.has(normalized)) {
    throw new CliConfigError(`Invalid --output value "${raw}". Expected one of: text, json, ndjson.`, 'INVALID_OUTPUT_MODE');
  }
  return normalized;
}

function parsePositiveTimeoutInteger(trimmed: string, raw: string): number {
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new CliConfigError(`Invalid --timeout value "${raw}". Expected a positive integer in milliseconds.`, 'INVALID_TIMEOUT');
  }
  return value;
}

function parseTimeoutMs(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new CliConfigError(`Invalid --timeout value "${raw}". Expected a positive integer in milliseconds.`, 'INVALID_TIMEOUT');
  }
  return parsePositiveTimeoutInteger(trimmed, raw);
}

function requireNonEmptyPath(flagName: string, raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new CliConfigError(`Option ${flagName} must not be empty.`, 'EMPTY_PATH_OPTION');
  }
  return resolve(trimmed);
}

function trimOptional(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

type ParsedRawCliArgs = ReturnType<typeof parseArgs<{ options: typeof CLI_OPTIONS_SPEC; allowPositionals: true; strict: true }>>;
type ParsedCliValues = ParsedRawCliArgs['values'];

function parseRawCliArgs(argv: string[]): ParsedRawCliArgs {
  try {
    return parseArgs({
      args: argv,
      options: CLI_OPTIONS_SPEC,
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new CliConfigError(message, 'PARSE_ARGS_ERROR');
  }
}

function buildGlobalOptions(values: ParsedCliValues): CliGlobalOptions {
  return {
    dataDir: requireNonEmptyPath('--data-dir', values['data-dir']),
    agentsHome: requireNonEmptyPath('--agents-home', values['agents-home']),
    ephemeral: values.ephemeral,
    noHooks: values['no-hooks'],
    unrestrictedFs: values['unrestricted-fs'],
    quiet: values.quiet,
    output: parseOutputMode(values.output),
    help: values.help,
    version: values.version,
  };
}

function buildProviderOptions(values: ParsedCliValues): CliProviderOptions {
  return {
    provider: trimOptional(values.provider),
    model: trimOptional(values.model),
    baseUrl: trimOptional(values['base-url']),
    apiKeyEnv: trimOptional(values['api-key-env']),
    apiKey: values['api-key'],
  };
}

function isStandaloneVersionFlag(values: ParsedCliValues, positionals: string[]): boolean {
  return values.version && positionals.length === 0;
}

function resolveHelpOrVersionPrefix(values: ParsedCliValues, positionals: string[], globalOptions: CliGlobalOptions): ParsedCliCommand | null {
  if (isStandaloneVersionFlag(values, positionals)) {
    return { command: 'version', global: globalOptions };
  }
  const [rawCommand, firstArg] = positionals;
  if (!rawCommand) {
    return { command: 'help', topic: undefined, global: globalOptions };
  }
  if (rawCommand === 'help') {
    return { command: 'help', topic: firstArg, global: globalOptions };
  }
  return null;
}

function resolveMetaCommand(rawCommand: string, values: ParsedCliValues, globalOptions: CliGlobalOptions): ParsedCliCommand | null {
  if (rawCommand === 'version') {
    return { command: 'version', global: globalOptions };
  }
  if (values.help) {
    return { command: 'help', topic: rawCommand, global: globalOptions };
  }
  return null;
}

function buildRunCommand(
  values: ParsedCliValues,
  globalOptions: CliGlobalOptions,
  providerOptions: CliProviderOptions,
  restPositionals: string[],
  defaultCwd: string,
): ParsedCliCommand {
  const cwd = requireNonEmptyPath('--cwd', values.cwd) ?? resolve(defaultCwd);
  const runOptions: CliRunOptions = {
    ...globalOptions,
    ...providerOptions,
    cwd,
    agent: trimOptional(values.agent),
    line: trimOptional(values.line),
    prompt: values.prompt,
    promptFile: requireNonEmptyPath('--prompt-file', values['prompt-file']),
    skillsDir: requireNonEmptyPath('--skills-dir', values['skills-dir']),
    traceOut: requireNonEmptyPath('--trace-out', values['trace-out']),
    timeoutMs: parseTimeoutMs(values.timeout),
    positionals: restPositionals,
  };
  return { command: 'run', options: runOptions, global: globalOptions };
}

function buildBootstrapCommand(
  values: ParsedCliValues,
  globalOptions: CliGlobalOptions,
  providerOptions: CliProviderOptions,
  restPositionals: string[],
): ParsedCliCommand {
  if (restPositionals.length > 0) {
    throw new CliConfigError(`Unexpected positional arguments for bootstrap: ${restPositionals.join(' ')}`, 'UNEXPECTED_POSITIONALS');
  }
  const bootstrapOptions: CliBootstrapOptions = {
    ...globalOptions,
    ...providerOptions,
    cwd: requireNonEmptyPath('--cwd', values.cwd),
  };
  return { command: 'bootstrap', options: bootstrapOptions, global: globalOptions };
}

const RUN_COMMANDS = new Set(['run', 'exec']);

function buildActionCommand(
  rawCommand: string,
  values: ParsedCliValues,
  globalOptions: CliGlobalOptions,
  restPositionals: string[],
  defaultCwd: string,
): ParsedCliCommand {
  const providerOptions = buildProviderOptions(values);
  if (RUN_COMMANDS.has(rawCommand)) {
    return buildRunCommand(values, globalOptions, providerOptions, restPositionals, defaultCwd);
  }
  if (rawCommand === 'bootstrap') {
    return buildBootstrapCommand(values, globalOptions, providerOptions, restPositionals);
  }
  throw new CliConfigError(`Unknown command "${rawCommand}". Run "lilka --help" to see available commands.`, 'UNKNOWN_COMMAND');
}

export function parseCliArgs(argv: string[], defaultCwd = process.cwd()): ParsedCliCommand {
  const parsed = parseRawCliArgs(argv);
  const values = parsed.values;
  const positionals = [...parsed.positionals];
  const globalOptions = buildGlobalOptions(values);

  const immediate = resolveHelpOrVersionPrefix(values, positionals, globalOptions);
  if (immediate) return immediate;

  const [rawCommand, ...restPositionals] = positionals;
  const meta = resolveMetaCommand(rawCommand, values, globalOptions);
  if (meta) return meta;

  return buildActionCommand(rawCommand, values, globalOptions, restPositionals, defaultCwd);
}

export function formatCliHelp(topic?: string): string {
  if (topic === 'run' || topic === 'exec') {
    return [
      'Usage: lilka run [options] [prompt | -]',
      'Alias: lilka exec [options] [prompt | -]',
      '',
      'Run a headless agent prompt or multi-step Line against a local workspace.',
      '',
      'Execution options:',
      '  --cwd <path>             Workspace directory (defaults to current working directory)',
      '  --agent <name|id>        Target agent name, slug, or ID (defaults to project lilkagent)',
      '  --line <slug|id>         Execute a multi-step Line (agency) instead of single-agent chat',
      '  -p, --prompt <text>      Inline prompt text (alternative to positional prompt)',
      '  --prompt-file <path>     Read prompt text from a UTF-8 file',
      '  --skills-dir <path>      Mount skills from a directory into <cwd>/.agents/skills/',
      '  --trace-out <path>       Write full canonical execution trace JSON to <path>',
      '  --timeout <ms>           Abort execution after <ms> milliseconds (exit code 124)',
      '',
      'Provider & model options:',
      '  --provider <name>        Provider name (anthropic, openai, deepseek, google, openrouter, custom)',
      '  --model <name>           Model identifier to upsert and bind for this run',
      '  --base-url <url>         Override provider base URL (enables OpenAI-compatible custom endpoints)',
      '  --api-key-env <VAR>      Environment variable name containing the API key',
      '  --api-key <key>          API key literal',
      '',
      'Isolation & output options:',
      '  --ephemeral              Run with an isolated temporary data/database/agents directory',
      '  --data-dir <path>        Override LILKA_DATA_DIR and SQLite database directory',
      '  --agents-home <path>     Override LILKA_AGENTS_HOME',
      '  --no-hooks               Disable default background LLM hooks',
      '  --unrestricted-fs        Allow filesystem tools to access paths outside the workspace',
      '  -o, --output <mode>      Output mode: text (default), json, ndjson',
      '  -q, --quiet              Suppress non-essential diagnostic output',
      '',
      'Exit codes: 0 completed, 1 execution error, 2 CLI/config error, 124 timeout, 130 interrupted',
      '',
    ].join('\n');
  }

  if (topic === 'bootstrap') {
    return [
      'Usage: lilka bootstrap [options]',
      '',
      'Initialize the Lilka headless SQLite database, deferred seeds, optional project, and provider/model.',
      '',
      'Options:',
      '  --cwd <path>             Optional workspace directory to register as a project',
      '  --provider <name>        Provider name to configure',
      '  --model <name>           Model identifier to register',
      '  --base-url <url>         Provider base URL',
      '  --api-key-env <VAR>      Environment variable name containing the API key',
      '  --api-key <key>          API key literal',
      '  --ephemeral              Bootstrap inside a temporary directory (for smoke checks)',
      '  --data-dir <path>        Override LILKA_DATA_DIR',
      '  --agents-home <path>     Override LILKA_AGENTS_HOME',
      '  --no-hooks               Disable default background LLM hooks',
      '  -o, --output <mode>      Output mode: text (default), json, ndjson',
      '  -q, --quiet              Suppress non-essential diagnostic output',
      '',
    ].join('\n');
  }

  return [
    'Usage: lilka <command> [options]',
    '',
    'Commands:',
    '  run, exec     Run a headless prompt or Line against a workspace',
    '  chat          Start an interactive multi-turn terminal REPL',
    '  bootstrap     Initialize Lilka runtime storage, provider, and model',
    '  serve         Start the local Lilka daemon (Fastify + tRPC) for fast CLI attach',
    '  doctor        Verify Bun, SQLite, sqlite-vec, harness-fs, git, and providers',
    '  projects      Manage projects (list, init, info, remove)',
    '  agents        Manage agents (list, show, create, update, delete)',
    '  lines         Inspect Lines, stations, tasks, and logs',
    '  models        List or sync registered models',
    '  providers     List, configure API keys, or test providers',
    '  skills        List, read, or attach skills',
    '  mcps          List, add, connect, disconnect, or test MCP servers',
    '  acps          List or configure ACP providers',
    '  help          Show help for a command',
    '  version       Print the Lilka CLI version',
    '',
    'Global options:',
    '  -h, --help               Show help',
    '  -v, --version            Show version',
    '  -o, --output <mode>      Output mode: text (default), json, ndjson',
    '  -q, --quiet              Suppress non-essential diagnostics',
    '  --ephemeral              Use an isolated temporary state directory cleaned up on exit',
    '  --data-dir <path>        Override LILKA_DATA_DIR',
    '  --agents-home <path>     Override LILKA_AGENTS_HOME',
    '  --no-hooks               Disable default background LLM hooks',
    '  --unrestricted-fs        Disable workspace filesystem boundary for tools',
    '',
    'Run "lilka <command> --help" for command-specific options.',
    '',
  ].join('\n');
}

export const TIER2_MANAGE_COMMANDS = ['projects', 'agents', 'lines', 'models', 'providers', 'skills', 'mcps', 'acps', 'doctor'] as const;
export type Tier2ManageCommand = (typeof TIER2_MANAGE_COMMANDS)[number];
export type Tier2BuiltinCommand = 'serve' | 'chat' | Tier2ManageCommand;

const TIER2_BUILTIN_SET = new Set<string>(['serve', 'chat', ...TIER2_MANAGE_COMMANDS]);
const GLOBAL_VALUE_FLAGS = new Set(['--data-dir', '--agents-home', '--output', '-o']);

export interface ExtractedTier2Invocation {
  command: Tier2BuiltinCommand;
  subArgs: string[];
  global: CliGlobalOptions;
}

type BooleanGlobalFlagKey = 'ephemeral' | 'noHooks' | 'unrestrictedFs' | 'quiet' | 'help' | 'version';

const GLOBAL_BOOL_FLAG_MAP: Readonly<Record<string, BooleanGlobalFlagKey>> = {
  '--ephemeral': 'ephemeral',
  '--no-hooks': 'noHooks',
  '--unrestricted-fs': 'unrestrictedFs',
  '--quiet': 'quiet',
  '-q': 'quiet',
  '--help': 'help',
  '-h': 'help',
  '--version': 'version',
  '-v': 'version',
};

const GLOBAL_VALUE_FLAG_HANDLERS: Readonly<Record<string, (global: CliGlobalOptions, value: string | undefined) => void>> = {
  '--data-dir': (global, value) => {
    global.dataDir = requireNonEmptyPath('--data-dir', value);
  },
  '--agents-home': (global, value) => {
    global.agentsHome = requireNonEmptyPath('--agents-home', value);
  },
  '--output': (global, value) => {
    global.output = parseOutputMode(value);
  },
  '-o': (global, value) => {
    global.output = parseOutputMode(value);
  },
};

function createDefaultGlobalOptions(): CliGlobalOptions {
  return {
    ephemeral: false,
    noHooks: false,
    unrestrictedFs: false,
    quiet: false,
    output: 'text',
    help: false,
    version: false,
  };
}

function collectPreFlagToken(argv: string[], index: number, preTokens: string[]): number {
  const token = argv[index];
  preTokens.push(token);
  if (GLOBAL_VALUE_FLAGS.has(token) && index + 1 < argv.length) {
    preTokens.push(argv[index + 1]);
    return index + 1;
  }
  return index;
}

function matchTier2BuiltinIndex(token: string, index: number): number {
  return TIER2_BUILTIN_SET.has(token.toLowerCase()) ? index : -1;
}

function scanTier2Command(argv: string[]): { commandIndex: number; preTokens: string[] } {
  const preTokens: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--') break;
    if (!token.startsWith('-')) {
      return { commandIndex: matchTier2BuiltinIndex(token, index), preTokens };
    }
    index = collectPreFlagToken(argv, index, preTokens);
  }
  return { commandIndex: -1, preTokens };
}

function extractFlagAndValue(token: string, preTokens: string[], index: number): { flagName: string; value: string | undefined; nextIndex: number } {
  const eqIndex = token.indexOf('=');
  if (eqIndex !== -1) {
    return { flagName: token.slice(0, eqIndex), value: token.slice(eqIndex + 1), nextIndex: index };
  }
  return { flagName: token, value: preTokens[index + 1], nextIndex: index + 1 };
}

function applyPreFlagToken(global: CliGlobalOptions, preTokens: string[], index: number): number {
  const token = preTokens[index];
  const boolKey = GLOBAL_BOOL_FLAG_MAP[token];
  if (boolKey) {
    global[boolKey] = true;
    return index;
  }
  const { flagName, value, nextIndex } = extractFlagAndValue(token, preTokens, index);
  const handler = GLOBAL_VALUE_FLAG_HANDLERS[flagName];
  if (!handler) return index;
  handler(global, value);
  return nextIndex;
}

function parsePreGlobalFlags(preTokens: string[]): CliGlobalOptions {
  const global = createDefaultGlobalOptions();
  for (let index = 0; index < preTokens.length; index += 1) {
    index = applyPreFlagToken(global, preTokens, index);
  }
  return global;
}

/**
 * Extracts a Tier 2 built-in subcommand (`serve`, `chat`, `doctor`, `projects`, ...)
 * along with any global flags that appeared before the subcommand token, while
 * passing all remaining subcommand-specific flags untouched in `subArgs`.
 */
export function extractTier2Invocation(argv: string[]): ExtractedTier2Invocation | null {
  const { commandIndex, preTokens } = scanTier2Command(argv);
  if (commandIndex < 0) return null;

  const commandToken = argv[commandIndex];
  if (!commandToken) return null;

  return {
    command: commandToken.toLowerCase() as Tier2BuiltinCommand,
    subArgs: argv.slice(commandIndex + 1),
    global: parsePreGlobalFlags(preTokens),
  };
}
