import type { INestApplicationContext } from '@nestjs/common';
import type { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { CreateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/delete-acp-provider.use-case';
import { QueryAcpProvidersUseCase } from '@/server/lilka/acps/domain/use-cases/query-acp-providers.use-case';
import { TestAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/test-acp-provider.use-case';
import { UpdateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/update-acp-provider.use-case';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  asNullableString,
  asString,
  asStringList,
  buildDaemonOptions,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  orDash,
  parseBooleanString,
  parseKeyValuePairs,
  parseScopedArgs,
  requirePositional,
  type ScopedArgValues,
  writeJson,
} from './shared';

interface SerializedAcpItem {
  id: string;
  name: string;
  command: string;
  args: string[];
  registryId: string | null;
  installedVersion: string | null;
  lastTestStatus: string | null;
  lastTestError: string | null;
}

function serializeAcpProvider(provider: {
  id?: unknown;
  name?: unknown;
  command?: unknown;
  args?: unknown;
  registryId?: unknown;
  installedVersion?: unknown;
  lastTestStatus?: unknown;
  lastTestError?: unknown;
}): SerializedAcpItem {
  return {
    id: String(provider.id),
    name: String(provider.name),
    command: String(provider.command),
    args: asStringList(provider.args),
    registryId: asNullableString(provider.registryId),
    installedVersion: asNullableString(provider.installedVersion),
    lastTestStatus: asNullableString(provider.lastTestStatus),
    lastTestError: asNullableString(provider.lastTestError),
  };
}

function writeAcpsListOutput(global: CliGlobalOptions, io: CliIo, items: SerializedAcpItem[]): void {
  if (isJsonOutput(global)) {
    writeJson(io, { acps: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No ACP providers configured.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'COMMAND', 'STATUS', 'VERSION'],
      items.map((item) => [item.id, item.name, item.command, item.lastTestStatus ?? 'untested', orDash(item.installedVersion)]),
    )}\n`,
  );
}

async function handleAcpsList(global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => (await client.acpRouter.queryAcpProviders.query()).map(serializeAcpProvider),
    local: async (runtime) => (await runtime.app.get(QueryAcpProvidersUseCase, { strict: false }).execute()).map(serializeAcpProvider),
  });
  writeAcpsListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

interface AcpConfigureParams {
  target: string;
  enabled: boolean | undefined;
  newName: string | undefined;
  command: string | undefined;
  argsList: string[];
  envData: Record<string, string> | undefined;
  shouldTest: boolean;
}

interface AcpConfigureResult {
  configured: true;
  enabled: boolean;
  created?: boolean;
  provider: { id: string; name: string; command: string; args?: string[] } | null;
  test?: { ok: boolean; error?: string | null };
}

function matchesAcpTarget(item: AcpProviderEntity, target: string, lowered: string): boolean {
  if (item.id === target || item.name.toLowerCase() === lowered) return true;
  return Boolean(item.registryId && item.registryId.toLowerCase() === lowered);
}

async function runOptionalAcpTest(app: INestApplicationContext, providerId: AcpProviderEntity['id'], shouldTest: boolean) {
  if (!shouldTest) return {};
  const checked = await app.get(TestAcpProviderUseCase, { strict: false }).execute(providerId);
  return { test: { ok: checked.ok, error: checked.error ?? null } };
}

async function disableAcpProviderLocally(app: INestApplicationContext, existing: AcpProviderEntity | undefined): Promise<AcpConfigureResult> {
  if (!existing) return { configured: true, enabled: false, provider: null };
  const deleted = await app.get(DeleteAcpProviderUseCase, { strict: false }).execute(existing.id);
  return { configured: true, enabled: false, provider: { id: deleted.id, name: deleted.name, command: deleted.command } };
}

async function createAcpProviderLocally(app: INestApplicationContext, params: AcpConfigureParams): Promise<AcpConfigureResult> {
  if (!params.command) {
    throw new CliConfigError(`ACP provider "${params.target}" not found. Pass --command <cmd> to register a new ACP provider.`, 'ACP_NOT_FOUND');
  }
  const argsPart = params.argsList.length > 0 ? { args: params.argsList } : {};
  const envPart = params.envData ? { envData: params.envData } : {};
  const created = await app.get(CreateAcpProviderUseCase, { strict: false }).execute({
    name: params.newName ?? params.target,
    command: params.command,
    ...argsPart,
    ...envPart,
  });
  const testPart = await runOptionalAcpTest(app, created.id, params.shouldTest);
  return {
    configured: true,
    enabled: true,
    created: true,
    provider: { id: created.id, name: created.name, command: created.command, args: created.args ?? [] },
    ...testPart,
  };
}

function buildAcpUpdatePatch(params: AcpConfigureParams): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (params.newName !== undefined) patch.name = params.newName;
  if (params.command !== undefined) patch.command = params.command;
  if (params.argsList.length > 0) patch.args = params.argsList;
  if (params.envData !== undefined) patch.envData = params.envData;
  return patch;
}

async function updateAcpProviderLocally(app: INestApplicationContext, existing: AcpProviderEntity, params: AcpConfigureParams): Promise<AcpConfigureResult> {
  const patch = buildAcpUpdatePatch(params);
  const updated = Object.keys(patch).length > 0 ? await app.get(UpdateAcpProviderUseCase, { strict: false }).execute(existing.id, patch) : existing;
  const testPart = await runOptionalAcpTest(app, updated.id, params.shouldTest);
  return {
    configured: true,
    enabled: true,
    created: false,
    provider: { id: updated.id, name: updated.name, command: updated.command, args: updated.args ?? [] },
    ...testPart,
  };
}

async function configureAcpLocally(app: INestApplicationContext, params: AcpConfigureParams): Promise<AcpConfigureResult> {
  const all = await app.get(QueryAcpProvidersUseCase, { strict: false }).execute();
  const lowered = params.target.toLowerCase();
  const existing = all.find((item) => matchesAcpTarget(item, params.target, lowered));

  if (params.enabled === false) return disableAcpProviderLocally(app, existing);
  if (!existing) return createAcpProviderLocally(app, params);
  return updateAcpProviderLocally(app, existing, params);
}

function writeAcpConfigureOutput(global: CliGlobalOptions, io: CliIo, target: string, result: AcpConfigureResult): void {
  if (isJsonOutput(global)) {
    writeJson(io, result);
    return;
  }
  if (!result.enabled) {
    const message = result.provider
      ? `Disabled ACP provider "${result.provider.name}" (${result.provider.id}).\n`
      : `ACP provider "${target}" is already disabled.\n`;
    io.stdoutWrite(message);
    return;
  }
  if (result.provider) {
    io.stdoutWrite(`Configured ACP provider "${result.provider.name}" (${result.provider.id}, command=${result.provider.command}).\n`);
  }
}

async function handleAcpsConfigure(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka acps configure <id|name> [--enabled true|false] [--command <cmd>] [--args <arg>...]');
  const params: AcpConfigureParams = {
    target,
    enabled: parseBooleanString(asString(values.enabled), '--enabled'),
    newName: asString(values.name),
    command: asString(values.command),
    argsList: asStringList(values.args),
    envData: parseKeyValuePairs(asStringList(values.env)),
    shouldTest: values.test === true,
  };

  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => configureAcpLocally(runtime.app, params),
  });
  writeAcpConfigureOutput(global, io, target, result);
  return CLI_EXIT_CODES.completed;
}

export async function handleAcps(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    name: { type: 'string' },
    command: { type: 'string' },
    args: { type: 'string', multiple: true },
    env: { type: 'string', multiple: true },
    enabled: { type: 'string' },
    test: { type: 'boolean', default: false },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();

  if (action === 'list') return handleAcpsList(global, io, options);
  if (action === 'configure') return handleAcpsConfigure(values, positionals, global, io, options);
  throw new CliConfigError(`Unknown acps action "${action}". Expected one of: list, configure.`, 'UNKNOWN_SUBCOMMAND');
}
