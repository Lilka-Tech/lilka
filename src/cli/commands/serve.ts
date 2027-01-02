import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { isAllowedLocalHost } from '@/server/shared/helpers/http/local-origin-policy';
import {
  applyCliRuntimeEnvIsolation,
  removeDaemonEndpointFile,
  resolveCliServerEndpointFile,
  writeDaemonEndpointFile,
} from '../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo, type CliOutputMode } from '../types';

const VALID_OUTPUT_MODES = new Set<CliOutputMode>(['text', 'json', 'ndjson']);

export interface ParsedServeArgs {
  host: string;
  port: number;
  endpointFile?: string;
  help: boolean;
  global: CliGlobalOptions;
}

export interface ServeReadyInfo {
  schemaVersion: 1;
  event: 'lilka-cli-server-ready';
  host: string;
  port: number;
  url: string;
  trpcUrl: string;
  healthUrl: string;
  pid: number;
  startedAt: string;
  endpointFile: string;
  dataDir: string;
  databasePath: string;
  bootstrapMs: number;
}

export interface RunServeOptions {
  signal?: AbortSignal;
  onReady?: (info: ServeReadyInfo) => void;
}

const SERVE_OPTIONS_SPEC = {
  port: { type: 'string', short: 'p' },
  host: { type: 'string' },
  'endpoint-file': { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
  output: { type: 'string', short: 'o' },
  quiet: { type: 'boolean', short: 'q' },
  ephemeral: { type: 'boolean' },
  'no-hooks': { type: 'boolean' },
  'unrestricted-fs': { type: 'boolean' },
  'data-dir': { type: 'string' },
  'agents-home': { type: 'string' },
} as const;

function createFallbackIo(): CliIo {
  return {
    stdoutWrite(chunk: string) {
      process.stdout.write(chunk);
    },
    stderrWrite(chunk: string) {
      process.stderr.write(chunk);
    },
    stdin: process.stdin,
    env: process.env,
  };
}

function parsePort(raw: string | undefined, envPort?: string): number {
  const source = raw ?? envPort;
  if (source === undefined || source.trim() === '') return 3000;
  const trimmed = source.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new CliConfigError(`Invalid --port value "${source}". Expected an integer between 0 and 65535.`, 'INVALID_PORT');
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) {
    throw new CliConfigError(`Invalid --port value "${source}". Expected an integer between 0 and 65535.`, 'INVALID_PORT');
  }
  return value;
}

function parseOutputMode(raw: string | undefined, fallback: CliOutputMode): CliOutputMode {
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase() as CliOutputMode;
  if (!VALID_OUTPUT_MODES.has(normalized)) {
    throw new CliConfigError(`Invalid --output value "${raw}". Expected one of: text, json, ndjson.`, 'INVALID_OUTPUT_MODE');
  }
  return normalized;
}

export function formatServeHelp(): string {
  return [
    'Usage: lilka serve [options]',
    '',
    'Start the local Lilka HTTP + tRPC + WebSocket daemon on loopback so CLI commands',
    'can attach instantly without paying NestJS cold boot.',
    '',
    'Options:',
    '  -p, --port <n>           Port to bind (default: PORT env or 3000; pass 0 for ephemeral port)',
    '  --host <addr>            Loopback host address (default: 127.0.0.1)',
    '  --endpoint-file <path>   Custom path for daemon discovery JSON (default: <dataDir>/.cli-server.json)',
    '  --data-dir <path>        Override LILKA_DATA_DIR and SQLite database directory',
    '  --agents-home <path>     Override LILKA_AGENTS_HOME',
    '  --ephemeral              Run daemon against an isolated temporary state directory',
    '  --no-hooks               Disable default background LLM hooks',
    '  -o, --output <mode>      Output mode: text (default), json, ndjson',
    '  -q, --quiet              Suppress non-essential output',
    '  -h, --help               Show this help text',
    '',
  ].join('\n');
}

type ParsedRawServeArgs = ReturnType<typeof parseArgs<{ options: typeof SERVE_OPTIONS_SPEC; allowPositionals: true; strict: true }>>;

function parseRawServeArgs(args: string[]): ParsedRawServeArgs {
  try {
    return parseArgs({
      args,
      options: SERVE_OPTIONS_SPEC,
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw new CliConfigError(error instanceof Error ? error.message : String(error), 'PARSE_ARGS_ERROR');
  }
}

function resolveOptionalTrimmedPath(raw: string | undefined, fallback?: string): string | undefined {
  const trimmed = raw?.trim();
  return trimmed ? resolve(trimmed) : fallback;
}

function mergeServeGlobalOptions(values: ParsedRawServeArgs['values'], global: CliGlobalOptions): CliGlobalOptions {
  return {
    dataDir: resolveOptionalTrimmedPath(values['data-dir'], global.dataDir),
    agentsHome: resolveOptionalTrimmedPath(values['agents-home'], global.agentsHome),
    ephemeral: values.ephemeral ?? global.ephemeral,
    noHooks: values['no-hooks'] ?? global.noHooks,
    unrestrictedFs: values['unrestricted-fs'] ?? global.unrestrictedFs,
    quiet: values.quiet ?? global.quiet,
    output: parseOutputMode(values.output, global.output),
    help: values.help || global.help,
    version: global.version,
  };
}

export function parseServeArgs(args: string[], global: CliGlobalOptions, env: NodeJS.ProcessEnv = process.env): ParsedServeArgs {
  const parsed = parseRawServeArgs(args);
  const values = parsed.values;

  if (parsed.positionals.length > 0 && !values.help) {
    throw new CliConfigError(`Unexpected positional arguments for serve: ${parsed.positionals.join(' ')}`, 'UNEXPECTED_POSITIONALS');
  }

  const host = (values.host ?? '127.0.0.1').trim();
  if (!isAllowedLocalHost(host)) {
    throw new CliConfigError(`Refusing to bind non-loopback host "${host}". Lilka daemon only binds to loopback addresses.`, 'FORBIDDEN_HOST');
  }

  const mergedGlobal = mergeServeGlobalOptions(values, global);
  return {
    host,
    port: parsePort(values.port, env.PORT),
    endpointFile: resolveOptionalTrimmedPath(values['endpoint-file']),
    help: mergedGlobal.help,
    global: mergedGlobal,
  };
}

function waitForShutdownSignal(externalSignal?: AbortSignal): Promise<void> {
  if (externalSignal?.aborted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolveWait) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      process.removeListener('SIGINT', finish);
      process.removeListener('SIGTERM', finish);
      externalSignal?.removeEventListener('abort', finish);
      resolveWait();
    };

    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
    externalSignal?.addEventListener('abort', finish, { once: true });
  });
}

/**
 * Starts the full Lilka daemon (`AppModule` + Fastify + tRPC + WebSocket subscriptions),
 * writes the `0600` endpoint discovery file, emits readiness metadata, and shuts down
 * cleanly on `SIGINT`, `SIGTERM`, or `options.signal`.
 */
export async function runServeCommand(args: string[], global: CliGlobalOptions, io?: CliIo, options: RunServeOptions = {}): Promise<number> {
  const effectiveIo = io ?? createFallbackIo();
  const parsed = parseServeArgs(args, global, effectiveIo.env ?? process.env);

  if (parsed.help) {
    effectiveIo.stdoutWrite(formatServeHelp());
    return CLI_EXIT_CODES.completed;
  }

  const startedAtMs = performance.now();
  const startedAtIso = new Date().toISOString();
  const previousAppVersion = process.env.LILKA_APP_VERSION;
  if (!process.env.LILKA_APP_VERSION?.trim()) {
    try {
      const pkgPath = resolve(__dirname, '../../../package.json');
      const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { version?: string };
      if (pkg.version?.trim()) process.env.LILKA_APP_VERSION = pkg.version.trim();
    } catch {
      // Keep default version when package.json cannot be read.
    }
  }
  const envHandle = await applyCliRuntimeEnvIsolation(parsed.global, {
    headless: false,
    defaultLogLevel: 'warn',
  });

  const endpointFile = parsed.endpointFile ?? resolveCliServerEndpointFile(envHandle.dataDir);
  let app: NestFastifyApplication | null = null;
  let endpointWritten = false;

  try {
    await import('reflect-metadata');
    const [
      { AppRouterHost },
      { AppModule },
      { LilkaBootstrapOrchestrator },
      { ProvidersSeed },
      { DesktopTrpcContext },
      { CreateNestAppHelper },
      { installHttpOwnership },
      { isAllowedLocalOrigin },
      { attachLocalSubscriptions },
    ] = await Promise.all([
      import('nestjs-trpc'),
      import('../../server/lilka/app.module.js'),
      import('../../server/lilka/bootstrap/lilka-bootstrap.orchestrator.js'),
      import('../../server/lilka/providers/outbound/seed/provider.seed.js'),
      import('../../server/lilka/user-settings/inbound/middlewares/desktop-trpc.context.js'),
      import('../../server/shared/helpers/create-nest-app.helper.js'),
      import('../../server/shared/helpers/http/install-http-ownership.js'),
      import('../../server/shared/helpers/http/local-origin-policy.js'),
      import('../../server/shared/helpers/http/local-subscriptions.js'),
    ]);

    const createdApp = await CreateNestAppHelper.create(AppModule, {
      cors: {
        origin: (origin, callback) => callback(null, isAllowedLocalOrigin(origin)),
        credentials: true,
      },
    });
    app = createdApp;

    const fastify = createdApp.getHttpAdapter().getInstance();
    fastify.addHook('onRequest', async (request, reply) => {
      if (!isAllowedLocalHost(request.headers.host)) {
        await reply.code(403).send({ error: 'FORBIDDEN_HOST' });
      }
    });
    installHttpOwnership(fastify);

    await createdApp.init();
    const subscriptions = attachLocalSubscriptions(createdApp.getHttpServer(), createdApp.get(AppRouterHost).appRouter, () =>
      createdApp.get(DesktopTrpcContext).create(),
    );
    fastify.addHook('preClose', async () => subscriptions.close());

    await createdApp.listen(parsed.port, parsed.host);

    const orchestrator = createdApp.get(LilkaBootstrapOrchestrator, { strict: false });
    await orchestrator?.runDeferredBootstrap();

    const address = createdApp.getHttpServer().address();
    const boundPort = typeof address === 'object' && address ? address.port : parsed.port;
    const normalizedHost = parsed.host.includes(':') && !parsed.host.startsWith('[') ? `[${parsed.host}]` : parsed.host;
    const url = `http://${normalizedHost}:${boundPort}`;

    await writeDaemonEndpointFile(endpointFile, {
      host: parsed.host,
      port: boundPort,
      pid: process.pid,
      startedAt: startedAtIso,
    });
    endpointWritten = true;

    const readyInfo: ServeReadyInfo = {
      schemaVersion: 1,
      event: 'lilka-cli-server-ready',
      host: parsed.host,
      port: boundPort,
      url,
      trpcUrl: `${url}/trpc`,
      healthUrl: `${url}/health`,
      pid: process.pid,
      startedAt: startedAtIso,
      endpointFile,
      dataDir: envHandle.dataDir,
      databasePath: envHandle.databasePath,
      bootstrapMs: Math.round(performance.now() - startedAtMs),
    };

    if (parsed.global.output === 'json' || parsed.global.output === 'ndjson') {
      effectiveIo.stdoutWrite(`${JSON.stringify(readyInfo)}\n`);
    } else if (!parsed.global.quiet) {
      effectiveIo.stdoutWrite(
        `${[
          `Lilka daemon listening on ${readyInfo.url} (pid ${readyInfo.pid}, booted in ${readyInfo.bootstrapMs}ms)`,
          `  tRPC:     ${readyInfo.trpcUrl}`,
          `  health:   ${readyInfo.healthUrl}`,
          `  endpoint: ${readyInfo.endpointFile}`,
          `  dataDir:  ${readyInfo.dataDir}`,
          'Press Ctrl+C to stop.',
        ].join('\n')}\n`,
      );
    }

    options.onReady?.(readyInfo);

    await waitForShutdownSignal(options.signal);

    await orchestrator?.whenDeferredBootstrapComplete().catch(() => undefined);
    const providersSeed = createdApp.get(ProvidersSeed, { strict: false });
    await providersSeed?.whenModelsSynced().catch(() => undefined);

    return CLI_EXIT_CODES.completed;
  } finally {
    if (endpointWritten) {
      await removeDaemonEndpointFile(endpointFile, process.pid);
    }
    if (app) {
      await app.close().catch(() => undefined);
    }
    if (envHandle.ephemeralDir) {
      await rm(envHandle.ephemeralDir, { recursive: true, force: true }).catch(() => undefined);
    }
    if (previousAppVersion === undefined) delete process.env.LILKA_APP_VERSION;
    else process.env.LILKA_APP_VERSION = previousAppVersion;
    envHandle.restoreEnv();
  }
}
