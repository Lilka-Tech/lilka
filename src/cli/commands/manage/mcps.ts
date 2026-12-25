import type { INestApplicationContext } from '@nestjs/common';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import type { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { ConnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/connect-mcp.use-case';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';
import { DisconnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/disconnect-mcp.use-case';
import { QueryMcpsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcps.use-case';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  arrayLength,
  asNullableString,
  asString,
  asStringList,
  buildDaemonOptions,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  orNull,
  parseKeyValuePairs,
  parseScopedArgs,
  requirePositional,
  type ScopedArgValues,
  truncate,
  writeJson,
} from './shared';

interface SerializedMcpItem {
  id: string;
  name: string;
  transport: string;
  command: string | null;
  args: string[];
  url: string | null;
  connectionStatus: string;
  toolCount: number;
}

function serializeDaemonMcp(mcp: {
  id?: unknown;
  name?: unknown;
  transport?: unknown;
  command?: unknown;
  args?: unknown;
  url?: unknown;
  connectionStatus?: unknown;
  tools?: unknown;
}): SerializedMcpItem {
  return {
    id: String(mcp.id),
    name: String(mcp.name),
    transport: String(mcp.transport),
    command: asNullableString(mcp.command),
    args: asStringList(mcp.args),
    url: asNullableString(mcp.url),
    connectionStatus: asString(mcp.connectionStatus) ?? 'disconnected',
    toolCount: arrayLength(mcp.tools),
  };
}

function serializeLocalMcp(mcp: McpEntity, connection: McpConnectionContract | undefined): SerializedMcpItem {
  const connected = connection ? connection.isConnected(mcp.id) : false;
  return {
    id: mcp.id,
    name: mcp.name,
    transport: mcp.transport,
    command: orNull(mcp.command),
    args: mcp.args ?? [],
    url: orNull(mcp.url),
    connectionStatus: connected ? 'connected' : 'disconnected',
    toolCount: arrayLength(mcp.tools),
  };
}

function writeMcpsListOutput(global: CliGlobalOptions, io: CliIo, items: SerializedMcpItem[]): void {
  if (isJsonOutput(global)) {
    writeJson(io, { mcps: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No MCP servers found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'TRANSPORT', 'STATUS', 'TOOLS', 'TARGET'],
      items.map((item) => [
        item.id,
        item.name,
        item.transport,
        item.connectionStatus,
        String(item.toolCount),
        truncate(item.url ?? [item.command, ...item.args].filter(Boolean).join(' '), 48),
      ]),
    )}\n`,
  );
}

async function handleMcpsList(global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => (await client.mcpRouter.queryMcps.query()).map(serializeDaemonMcp),
    local: async (runtime) => {
      const connection = runtime.app.get(McpConnectionContract, { strict: false });
      const list = await runtime.app.get(QueryMcpsUseCase, { strict: false }).execute();
      return list.map((mcp) => serializeLocalMcp(mcp, connection));
    },
  });
  writeMcpsListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

function parseMcpArgsList(rawArgsList: string[]): string[] {
  if (rawArgsList.length === 1 && rawArgsList[0].includes(',')) {
    return rawArgsList[0].split(',').filter(Boolean);
  }
  return rawArgsList;
}

function extractMcpAddInput(values: ScopedArgValues, positionals: string[]) {
  const name = asString(values.name) ?? asString(positionals[1]);
  if (!name) {
    throw new CliConfigError('Usage: lilka mcps add --name <name> (--command <cmd> [--args <arg>...] | --url <url>)', 'MISSING_ARGUMENT');
  }
  const command = asString(values.command);
  const url = asString(values.url);
  if (Boolean(command) === Boolean(url)) {
    throw new CliConfigError('Specify exactly one of --command <cmd> (stdio) or --url <https-url> (streamable-http).', 'INVALID_MCP_TRANSPORT');
  }
  return {
    name,
    command,
    url,
    args: parseMcpArgsList(asStringList(values.args)),
    envData: parseKeyValuePairs(asStringList(values.env)),
    transport: command ? McpTransport.STDIO : McpTransport.STREAMABLE_HTTP,
  };
}

function buildCreateMcpPayload(input: ReturnType<typeof extractMcpAddInput>) {
  const commandPart = input.command ? { command: input.command, ...(input.args.length > 0 ? { args: input.args } : {}) } : {};
  const urlPart = input.url ? { url: input.url } : {};
  const envPart = input.envData ? { envData: input.envData } : {};
  return { name: input.name, transport: input.transport, ...commandPart, ...urlPart, ...envPart };
}

async function createMcpLocally(app: INestApplicationContext, input: ReturnType<typeof extractMcpAddInput>) {
  const saved = await app.get(CreateMcpUseCase, { strict: false }).execute(buildCreateMcpPayload(input));
  return {
    created: true,
    mcp: {
      id: saved.id,
      name: saved.name,
      transport: saved.transport,
      command: orNull(saved.command),
      args: saved.args ?? [],
      url: orNull(saved.url),
    },
  };
}

async function handleMcpsAdd(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const input = extractMcpAddInput(values, positionals);
  const created = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => createMcpLocally(runtime.app, input),
  });

  if (isJsonOutput(global)) writeJson(io, created);
  else io.stdoutWrite(`Added MCP "${created.mcp.name}" (${created.mcp.id}, ${created.mcp.transport}).\n`);
  return CLI_EXIT_CODES.completed;
}

async function findMcpByTarget(app: INestApplicationContext, target: string): Promise<McpEntity> {
  const all = await app.get(QueryMcpsUseCase, { strict: false }).execute();
  const lowered = target.toLowerCase();
  const mcp = all.find((item) => item.id === target || item.name.toLowerCase() === lowered);
  if (!mcp) throw new CliConfigError(`MCP "${target}" not found.`, 'MCP_NOT_FOUND');
  return mcp;
}

async function connectMcpLocally(app: INestApplicationContext, target: string) {
  const mcp = await findMcpByTarget(app, target);
  const connected = await app.get(ConnectMcpUseCase, { strict: false }).execute(mcp.id);
  return { ok: true, id: connected.id, name: connected.name, connectionStatus: 'connected', toolCount: arrayLength(connected.tools) };
}

async function disconnectMcpLocally(app: INestApplicationContext, target: string) {
  const mcp = await findMcpByTarget(app, target);
  const disconnected = await app.get(DisconnectMcpUseCase, { strict: false }).execute(mcp.id);
  return { ok: true, id: disconnected.id, name: disconnected.name, connectionStatus: 'disconnected', toolCount: arrayLength(disconnected.tools) };
}

async function validateMcpSecurityPolicy(app: INestApplicationContext, mcp: McpEntity): Promise<{ policyValid: boolean; errorMessage: string | null }> {
  try {
    await app.get(McpSecurityPolicyService, { strict: false }).validateConfigWithResolvedHost(mcp);
    return { policyValid: true, errorMessage: null };
  } catch (error) {
    return { policyValid: false, errorMessage: error instanceof Error ? error.message : String(error) };
  }
}

async function runLiveMcpConnectionProbe(
  app: INestApplicationContext,
  mcp: McpEntity,
  connection: McpConnectionContract | undefined,
): Promise<{ connectedNow: boolean; toolCount: number; errorMessage: string | null }> {
  const connectMcp = app.get(ConnectMcpUseCase, { strict: false });
  const disconnectMcp = app.get(DisconnectMcpUseCase, { strict: false });
  try {
    const connected = await connectMcp.execute(mcp.id);
    const isConnected = connection ? connection.isConnected(mcp.id) : false;
    return { connectedNow: isConnected, toolCount: arrayLength(connected.tools), errorMessage: null };
  } catch (error) {
    return { connectedNow: false, toolCount: arrayLength(mcp.tools), errorMessage: error instanceof Error ? error.message : String(error) };
  } finally {
    const stillConnected = connection ? connection.isConnected(mcp.id) : false;
    if (!stillConnected) await disconnectMcp.execute(mcp.id).catch(() => undefined);
  }
}

async function testMcpLocally(app: INestApplicationContext, target: string, runLive: boolean) {
  const mcp = await findMcpByTarget(app, target);
  const connection = app.get(McpConnectionContract, { strict: false });
  const policyResult = await validateMcpSecurityPolicy(app, mcp);

  const probe =
    runLive && policyResult.policyValid
      ? await runLiveMcpConnectionProbe(app, mcp, connection)
      : {
          connectedNow: connection ? connection.isConnected(mcp.id) : false,
          toolCount: arrayLength(mcp.tools),
          errorMessage: policyResult.errorMessage,
        };

  const ok = runLive ? policyResult.policyValid && !probe.errorMessage && probe.connectedNow : policyResult.policyValid;
  return {
    ok,
    id: mcp.id,
    name: mcp.name,
    transport: mcp.transport,
    policyValid: policyResult.policyValid,
    connectionStatus: probe.connectedNow ? 'connected' : 'disconnected',
    toolCount: probe.toolCount,
    error: probe.errorMessage,
  };
}

async function handleMcpsConnect(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka mcps connect <id|name>');
  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => connectMcpLocally(runtime.app, target),
  });
  if (isJsonOutput(global)) writeJson(io, result);
  else io.stdoutWrite(`Connected MCP "${result.name}" (${result.toolCount} tools).\n`);
  return CLI_EXIT_CODES.completed;
}

async function handleMcpsDisconnect(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka mcps disconnect <id|name>');
  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => disconnectMcpLocally(runtime.app, target),
  });
  if (isJsonOutput(global)) writeJson(io, result);
  else io.stdoutWrite(`Disconnected MCP "${result.name}".\n`);
  return CLI_EXIT_CODES.completed;
}

async function handleMcpsTest(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka mcps test <id|name>');
  const runLive = values.live === true;
  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => testMcpLocally(runtime.app, target, runLive),
  });

  if (isJsonOutput(global)) {
    writeJson(io, result);
  } else {
    const suffix = result.error ? ` (${result.error})` : '';
    io.stdoutWrite(`MCP "${result.name}": ${result.ok ? 'OK' : 'FAILED'}${suffix}\n`);
  }
  return result.ok ? CLI_EXIT_CODES.completed : CLI_EXIT_CODES.executionError;
}

type McpActionHandler = (values: ScopedArgValues, positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions) => Promise<number>;

const MCP_ACTION_HANDLERS: Readonly<Record<string, McpActionHandler>> = {
  list: (_v, _p, global, io, options) => handleMcpsList(global, io, options),
  add: handleMcpsAdd,
  connect: (_v, positionals, global, io, options) => handleMcpsConnect(positionals, global, io, options),
  disconnect: (_v, positionals, global, io, options) => handleMcpsDisconnect(positionals, global, io, options),
  test: handleMcpsTest,
};

export async function handleMcps(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    name: { type: 'string' },
    command: { type: 'string' },
    args: { type: 'string', multiple: true },
    url: { type: 'string' },
    env: { type: 'string', multiple: true },
    live: { type: 'boolean', default: false },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const handler = MCP_ACTION_HANDLERS[action];
  if (!handler) {
    throw new CliConfigError(`Unknown mcps action "${action}". Expected one of: list, add, connect, disconnect, test.`, 'UNKNOWN_SUBCOMMAND');
  }
  return handler(values, positionals, global, io, options);
}
