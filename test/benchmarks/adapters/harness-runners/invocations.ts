import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { HarnessBinaryCheck, HarnessInvocation, HarnessInvocationParams } from './types';

export const LILKA_HARNESS = 'lilka-meta';

const CORPORATE_CLAUDE_ENV_KEYS = [
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'AWS_BEARER_TOKEN_BEDROCK',
];

const OPENAI_AUTH_ENV_KEYS = ['OPENAI_API_KEY', 'OPENAI_API_BASE', 'OPENAI_BASE_URL', 'OPENAI_HOST', 'OPENAI_ORG_ID', 'OPENAI_PROJECT'];

const GEMINI_OAUTH_ENV_KEYS = [
  'GEMINI_FORCE_OAUTH',
  'GEMINI_OAUTH_CREDS_PATH',
  'GOOGLE_GENAI_USE_VERTEXAI',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_GEMINI_BASE_URL',
];

const HARNESS_BINARY_HINTS: Record<string, { binary: string; installHint: string }> = {
  'claude-code': { binary: 'claude', installHint: 'npm install -g @anthropic-ai/claude-code' },
  codex: { binary: 'bunx', installHint: 'Install bun (https://bun.sh) to run bunx @openai/codex' },
  opencode: { binary: 'opencode', installHint: 'brew install opencode' },
  dsh: { binary: 'dsh', installHint: 'npm install -g @deepseek-ai/dsh' },
  'gemini-cli': { binary: 'bunx', installHint: 'Install bun (https://bun.sh) to run bunx -y @google/gemini-cli' },
  aider: { binary: 'aider', installHint: 'uv tool install aider-chat' },
  goose: { binary: 'goose', installHint: 'brew install block-goose-cli' },
};

export function isLilkaHarness(harness: string): boolean {
  return harness === LILKA_HARNESS;
}

export function isNativeGeminiHarness(harness: string): boolean {
  return harness === 'gemini-cli';
}

function buildCleanBaseEnv(stripKeys: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  const blocked = new Set(stripKeys);
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string' && !blocked.has(key)) {
      result[key] = value;
    }
  }
  return result;
}

function resolveLilkaBinary(): string {
  const built = path.resolve('dist-lilka-cli/bin/lilka');
  if (existsSync(built)) return built;
  return path.resolve('bin/lilka');
}

function buildLilkaInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const dataDir = path.join(params.harnessHome, 'lilka-data');
  const agentsHome = path.join(params.harnessHome, 'lilka-agents');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(agentsHome, { recursive: true });

  const command = [
    resolveLilkaBinary(),
    'run',
    '--cwd',
    params.repoDir,
    '--provider',
    'google',
    '--model',
    params.model,
    '--no-hooks',
    '--output',
    'ndjson',
    '--trace-out',
    params.traceOutPath,
    ...(params.timeoutMs > 0 ? ['--timeout', String(params.timeoutMs)] : []),
    '--data-dir',
    dataDir,
    '--agents-home',
    agentsHome,
    '--prompt',
    params.prompt,
  ];

  const env = buildCleanBaseEnv([]);
  env.GEMINI_API_KEY = params.apiKey;
  env.GOOGLE_GENERATIVE_AI_API_KEY = params.apiKey;
  env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
  env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
  return { command, env, traceOutPath: params.traceOutPath };
}

function buildClaudeInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const claudeHome = path.join(params.harnessHome, 'claude-home');
  mkdirSync(claudeHome, { recursive: true });
  const env = buildCleanBaseEnv(CORPORATE_CLAUDE_ENV_KEYS);
  env.HOME = claudeHome;
  env.XDG_CONFIG_HOME = path.join(claudeHome, '.config');
  env.XDG_STATE_HOME = path.join(claudeHome, '.local', 'state');
  env.ANTHROPIC_BASE_URL = params.bridgeUrl;
  env.ANTHROPIC_API_KEY = 'bench-local-bridge';
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  env.DISABLE_TELEMETRY = '1';
  return {
    command: ['claude', '-p', '--model', params.model, '--output-format', 'json', '--dangerously-skip-permissions', params.prompt],
    env,
  };
}

function buildCodexInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const codexHome = path.join(params.harnessHome, 'codex-home');
  mkdirSync(codexHome, { recursive: true });
  const env = buildCleanBaseEnv(OPENAI_AUTH_ENV_KEYS);
  env.CODEX_HOME = codexHome;
  env.BENCH_API_KEY = 'bench-local-bridge';
  return {
    command: [
      'bunx',
      '@openai/codex',
      'exec',
      '--skip-git-repo-check',
      '--sandbox',
      'danger-full-access',
      '--json',
      '-c',
      'model_provider="bench"',
      '-c',
      'model_providers.bench.name="Bench"',
      '-c',
      `model_providers.bench.base_url="${params.bridgeUrl}/v1"`,
      '-c',
      'model_providers.bench.env_key="BENCH_API_KEY"',
      '-c',
      'model_providers.bench.wire_api="responses"',
      '-m',
      params.model,
      params.prompt,
    ],
    env,
  };
}

function buildOpenCodeInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const ocHome = path.join(params.harnessHome, 'opencode-home');
  mkdirSync(ocHome, { recursive: true });
  const env = buildCleanBaseEnv(OPENAI_AUTH_ENV_KEYS);
  env.XDG_DATA_HOME = path.join(ocHome, 'data');
  env.XDG_CONFIG_HOME = path.join(ocHome, 'config');
  env.XDG_STATE_HOME = path.join(ocHome, 'state');
  env.XDG_CACHE_HOME = path.join(ocHome, 'cache');
  env.BENCH_API_KEY = 'bench-local-bridge';
  env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    provider: {
      bench: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Bench Gemini Bridge',
        options: {
          baseURL: `${params.bridgeUrl}/v1`,
          apiKey: '{env:BENCH_API_KEY}',
        },
        models: {
          [params.model]: { name: params.model },
        },
      },
    },
  });
  return {
    command: ['opencode', 'run', '--standalone', '--model', `bench/${params.model}`, '--format', 'json', '--auto', params.prompt],
    env,
  };
}

function buildDshInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const dshHome = path.join(params.harnessHome, 'dsh-home');
  mkdirSync(dshHome, { recursive: true });
  const env = buildCleanBaseEnv(OPENAI_AUTH_ENV_KEYS);
  env.HOME = dshHome;
  env.OPENAI_API_KEY = 'bench-local-bridge';
  env.DSH_API_KEY = 'bench-local-bridge';
  return {
    command: [
      'dsh',
      '--cwd',
      params.repoDir,
      '--provider',
      'openai',
      '--model',
      params.model,
      '--base-url',
      `${params.bridgeUrl}/v1`,
      '--output',
      'json',
      ...(params.timeoutMs > 0 ? ['--timeout', String(Math.ceil(params.timeoutMs / 1000))] : []),
      '--prompt',
      params.prompt,
    ],
    env,
  };
}

function ensureGeminiCliSettings(geminiHome: string): void {
  const settingsDir = path.join(geminiHome, '.gemini');
  mkdirSync(settingsDir, { recursive: true });
  const settingsPath = path.join(settingsDir, 'settings.json');
  if (!existsSync(settingsPath)) {
    const config = {
      security: {
        auth: {
          selectedType: 'gemini-api-key',
        },
      },
    };
    writeFileSync(settingsPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  }
}

function buildGeminiCliInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const geminiHome = path.join(params.harnessHome, 'gemini-cli-home');
  ensureGeminiCliSettings(geminiHome);
  const env = buildCleanBaseEnv(GEMINI_OAUTH_ENV_KEYS);
  env.HOME = geminiHome;
  env.XDG_CONFIG_HOME = path.join(geminiHome, '.config');
  env.XDG_STATE_HOME = path.join(geminiHome, '.local', 'state');
  env.GEMINI_API_KEY = params.apiKey;
  env.GOOGLE_GENERATIVE_AI_API_KEY = params.apiKey;
  env.GEMINI_CLI_TRUST_WORKSPACE = 'true';
  return {
    command: ['bunx', '-y', '@google/gemini-cli', '--yolo', '--skip-trust', '--model', params.model, '--output-format', 'json', '--prompt', params.prompt],
    env,
  };
}

function buildAiderInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const aiderHome = path.join(params.harnessHome, 'aider-home');
  mkdirSync(aiderHome, { recursive: true });
  const env = buildCleanBaseEnv([...OPENAI_AUTH_ENV_KEYS, 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY']);
  env.HOME = aiderHome;
  env.OPENAI_API_BASE = `${params.bridgeUrl}/v1`;
  env.OPENAI_BASE_URL = `${params.bridgeUrl}/v1`;
  env.OPENAI_API_KEY = 'bench-local-bridge';
  env.AIDER_ANALYTICS = 'false';
  env.AIDER_CHECK_UPDATE = 'false';
  return {
    command: [
      'aider',
      '--yes-always',
      '--no-auto-commits',
      '--no-dirty-commits',
      '--no-stream',
      '--no-pretty',
      '--no-gitignore',
      '--no-check-update',
      '--no-analytics',
      '--no-show-model-warnings',
      '--no-suggest-shell-commands',
      '--chat-history-file',
      path.join(aiderHome, 'aider.chat.history.md'),
      '--input-history-file',
      path.join(aiderHome, 'aider.input.history'),
      '--model',
      `openai/${params.model}`,
      '--openai-api-base',
      `${params.bridgeUrl}/v1`,
      '--openai-api-key',
      'bench-local-bridge',
      '--message',
      params.prompt,
    ],
    env,
  };
}

function buildGooseInvocation(params: HarnessInvocationParams): HarnessInvocation {
  const gooseHome = path.join(params.harnessHome, 'goose-home');
  mkdirSync(gooseHome, { recursive: true });
  const env = buildCleanBaseEnv(OPENAI_AUTH_ENV_KEYS);
  env.HOME = gooseHome;
  env.XDG_CONFIG_HOME = path.join(gooseHome, '.config');
  env.XDG_DATA_HOME = path.join(gooseHome, '.local', 'share');
  env.XDG_STATE_HOME = path.join(gooseHome, '.local', 'state');
  env.GOOSE_PROVIDER = 'openai';
  env.GOOSE_MODEL = params.model;
  env.GOOSE_MODE = 'auto';
  env.GOOSE_DISABLE_KEYRING = '1';
  env.OPENAI_HOST = params.bridgeUrl;
  env.OPENAI_BASE_URL = `${params.bridgeUrl}/v1`;
  env.OPENAI_API_KEY = 'bench-local-bridge';
  return {
    command: [
      'goose',
      'run',
      '--text',
      params.prompt,
      '--no-session',
      '--output-format',
      'stream-json',
      '--provider',
      'openai',
      '--model',
      params.model,
      '--with-builtin',
      'developer',
    ],
    env,
  };
}

type InvocationBuilder = (params: HarnessInvocationParams) => HarnessInvocation;

const EXTERNAL_HARNESS_BUILDERS: Readonly<Record<string, InvocationBuilder>> = {
  'claude-code': buildClaudeInvocation,
  codex: buildCodexInvocation,
  opencode: buildOpenCodeInvocation,
  dsh: buildDshInvocation,
  'gemini-cli': buildGeminiCliInvocation,
  aider: buildAiderInvocation,
  goose: buildGooseInvocation,
};

export function buildHarnessInvocation(params: HarnessInvocationParams): HarnessInvocation {
  if (isLilkaHarness(params.harness)) return buildLilkaInvocation(params);
  const builder = EXTERNAL_HARNESS_BUILDERS[params.harness];
  if (builder) return builder(params);
  throw new Error(`Unsupported harness: ${params.harness}`);
}

export function checkHarnessBinaryAvailability(harness: string, whichFn: (bin: string) => string | null = (bin) => Bun.which(bin)): HarnessBinaryCheck {
  if (isLilkaHarness(harness)) {
    const binary = resolveLilkaBinary();
    return {
      harness,
      binary,
      available: existsSync(binary),
      installHint: 'Run bun run build:cli-runtime or ensure bin/lilka is executable.',
    };
  }
  const spec = HARNESS_BINARY_HINTS[harness];
  if (!spec) {
    return {
      harness,
      binary: harness,
      available: false,
      installHint: `Unsupported local harness "${harness}".`,
    };
  }
  return {
    harness,
    binary: spec.binary,
    available: whichFn(spec.binary) !== null,
    installHint: spec.installHint,
  };
}
