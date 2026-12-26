import type { INestApplicationContext } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { diagnoseExecutor } from '@/server/lilka/messages/domain/services/executor-readiness';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { TestProviderUseCase } from '@/server/lilka/providers/domain/use-cases/test-provider.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { bootstrapCliProviderAndModel } from '../../services/cli-provider-bootstrap.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  asString,
  buildDaemonOptions,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  parseScopedArgs,
  requirePositional,
  resolveProviderByIdentifier,
  type ScopedArgValues,
  serializeProvider,
  truncate,
  writeJson,
} from './shared';

function formatProviderAuthColumn(item: { hasApiKey: boolean; configurationRequired: boolean }): string {
  if (item.hasApiKey) return 'configured';
  return item.configurationRequired ? 'missing' : 'none';
}

function writeProvidersListOutput(global: CliGlobalOptions, io: CliIo, items: Array<ReturnType<typeof serializeProvider>>): void {
  if (isJsonOutput(global)) {
    writeJson(io, { providers: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No providers found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'AUTH', 'BILLING', 'BASE_URL'],
      items.map((item) => [item.id, item.name, formatProviderAuthColumn(item), item.billingMode, truncate(item.baseUrl, 52)]),
    )}\n`,
  );
}

async function handleProvidersList(global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => (await client.providerRouter.queryProviders.query()).map(serializeProvider),
    local: async (runtime) => (await runtime.app.get(QueryProvidersUseCase, { strict: false }).execute()).map(serializeProvider),
  });
  writeProvidersListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

function extractSetKeyOptions(values: ScopedArgValues) {
  const apiKey = typeof values['api-key'] === 'string' ? values['api-key'] : undefined;
  const apiKeyEnv = asString(values['api-key-env']);
  const baseUrl = asString(values['base-url']);
  if (apiKey === undefined && !apiKeyEnv && !baseUrl) {
    throw new CliConfigError('Provide --api-key <key>, --api-key-env <VAR>, or --base-url <url>.', 'MISSING_CREDENTIALS');
  }
  return { apiKey, apiKeyEnv, baseUrl };
}

async function configureProviderKeyLocally(
  app: INestApplicationContext,
  providerArg: string,
  creds: { apiKey?: string; apiKeyEnv?: string; baseUrl?: string },
  env?: NodeJS.ProcessEnv,
) {
  const resolved = await bootstrapCliProviderAndModel(app, { provider: providerArg, ...creds }, { env, requireModel: false });
  if (!resolved) throw new CliConfigError(`Unable to configure provider "${providerArg}".`, 'PROVIDER_CONFIG_FAILED');
  return { updated: true, provider: serializeProvider(resolved.provider) };
}

async function handleProvidersSetKey(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const providerArg = requirePositional(positionals, 1, 'lilka providers set-key <provider> [--api-key <key> | --api-key-env <VAR>] [--base-url <url>]');
  const creds = extractSetKeyOptions(values);

  const updated = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => configureProviderKeyLocally(runtime.app, providerArg, creds, io.env),
  });

  if (isJsonOutput(global)) {
    writeJson(io, updated);
  } else {
    const authLabel = updated.provider.hasApiKey ? 'configured' : 'none';
    io.stdoutWrite(`Configured provider "${updated.provider.name}" (${updated.provider.id}) [auth=${authLabel}, baseUrl=${updated.provider.baseUrl}].\n`);
  }
  return CLI_EXIT_CODES.completed;
}

function buildProbeModel(provider: ProviderEntity, providerModels: ModelEntity[]): ModelEntity {
  if (providerModels[0] !== undefined) {
    return Object.assign(providerModels[0], { provider });
  }
  return {
    id: `probe-${provider.id}`,
    name: 'probe-model',
    provider,
    supportsTools: true,
    supportsStreaming: true,
    interactionKind: 'generative',
  } as ModelEntity;
}

function buildSyntheticProbeAgent(provider: ProviderEntity, probeModel: ModelEntity): AgentEntity {
  return {
    id: `probe-agent-${provider.id}` as UUID,
    name: 'provider-probe',
    type: AgentType.INTERNAL,
    model: probeModel,
    executionSequence: [{ type: 'model', id: probeModel.id as UUID }],
    resolvedExecutionSequence: [{ type: 'model', id: probeModel.id as UUID, entity: probeModel }],
  } as unknown as AgentEntity;
}

async function testProviderLocally(app: INestApplicationContext, providerArg: string, runLive: boolean) {
  const provider = await resolveProviderByIdentifier(app, providerArg);
  if (!provider) throw new CliConfigError(`Provider "${providerArg}" not found.`, 'PROVIDER_NOT_FOUND');

  const providerModels = await app.get(ModelsRepository, { strict: false }).findByProvider(provider.id);
  const diagnostic = diagnoseExecutor(buildSyntheticProbeAgent(provider, buildProbeModel(provider, providerModels)));
  const configOk = diagnostic.status === 'configured';

  const live = runLive ? await app.get(TestProviderUseCase, { strict: false }).execute(provider.id) : undefined;
  const ok = live ? Boolean(live.ok) : configOk;
  return { ok, provider: serializeProvider(provider), diagnostic, ...(live ? { live } : {}) };
}

function extractProviderTestReason(result: Awaited<ReturnType<typeof testProviderLocally>>): string {
  if (result.live && result.live.error) return result.live.error;
  const firstResource = result.diagnostic.resources[0];
  return firstResource ? (firstResource.reason ?? '') : '';
}

function writeProviderTestOutput(global: CliGlobalOptions, io: CliIo, result: Awaited<ReturnType<typeof testProviderLocally>>): void {
  if (isJsonOutput(global)) {
    writeJson(io, result);
    return;
  }
  const reason = extractProviderTestReason(result);
  const suffix = reason ? ` (${reason})` : '';
  io.stdoutWrite(`Provider "${result.provider.name}": ${result.ok ? 'OK' : 'UNAVAILABLE'}${suffix}\n`);
}

async function handleProvidersTest(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const providerArg = requirePositional(positionals, 1, 'lilka providers test <provider> [--live]');
  const runLive = values.live === true;

  const result = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => testProviderLocally(runtime.app, providerArg, runLive),
  });

  writeProviderTestOutput(global, io, result);
  return result.ok ? CLI_EXIT_CODES.completed : CLI_EXIT_CODES.executionError;
}

type ProviderActionHandler = (
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
) => Promise<number>;

const PROVIDER_ACTION_HANDLERS: Readonly<Record<string, ProviderActionHandler>> = {
  list: (_v, _p, global, io, options) => handleProvidersList(global, io, options),
  'set-key': handleProvidersSetKey,
  test: handleProvidersTest,
};

export async function handleProviders(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    'api-key': { type: 'string' },
    'api-key-env': { type: 'string' },
    'base-url': { type: 'string' },
    live: { type: 'boolean', default: false },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const handler = PROVIDER_ACTION_HANDLERS[action];
  if (!handler) {
    throw new CliConfigError(`Unknown providers action "${action}". Expected one of: list, set-key, test.`, 'UNKNOWN_SUBCOMMAND');
  }
  return handler(values, positionals, global, io, options);
}
