import type { INestApplicationContext } from '@nestjs/common';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { ModelSyncContract } from '@/server/lilka/providers/domain/contracts/model-sync.contract';
import { SyncAllModelsUseCase } from '@/server/lilka/providers/domain/use-cases/sync-all-models.use-case';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  asNullableString,
  asRecord,
  asString,
  buildDaemonOptions,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  normalizeProviderLookup,
  orDash,
  orNull,
  parseScopedArgs,
  resolveProviderByIdentifier,
  writeJson,
} from './shared';

interface SerializedModelItem {
  id: string;
  name: string;
  providerId: string | null;
  providerName: string | null;
  interactionKind: string;
  contextWindow: number | null;
  supportsTools: boolean;
  supportsStreaming: boolean;
}

function matchesDaemonModelProvider(model: { provider?: unknown }, requestedProvider: string, filterKey: string): boolean {
  const provider = asRecord(model.provider);
  const providerId = provider ? (asString(provider.id) ?? '') : '';
  const providerName = provider ? (asString(provider.name) ?? '').toLowerCase() : '';
  return providerId === requestedProvider || providerName === filterKey;
}

function serializeDaemonModel(model: {
  id?: unknown;
  name?: unknown;
  provider?: unknown;
  interactionKind?: unknown;
  contextWindow?: unknown;
  supportsTools?: unknown;
  supportsStreaming?: unknown;
}): SerializedModelItem {
  const provider = asRecord(model.provider);
  return {
    id: String(model.id),
    name: String(model.name),
    providerId: provider ? asNullableString(provider.id) : null,
    providerName: provider ? asNullableString(provider.name) : null,
    interactionKind: asString(model.interactionKind) ?? 'generative',
    contextWindow: typeof model.contextWindow === 'number' ? model.contextWindow : null,
    supportsTools: Boolean(model.supportsTools),
    supportsStreaming: Boolean(model.supportsStreaming),
  };
}

function serializeLocalModel(model: ModelEntity): SerializedModelItem {
  return {
    id: model.id,
    name: model.name,
    providerId: model.provider ? model.provider.id : null,
    providerName: model.provider ? model.provider.name : null,
    interactionKind: model.interactionKind ?? 'generative',
    contextWindow: orNull(model.contextWindow),
    supportsTools: Boolean(model.supportsTools),
    supportsStreaming: Boolean(model.supportsStreaming),
  };
}

async function queryLocalModels(app: INestApplicationContext, requestedProvider?: string): Promise<SerializedModelItem[]> {
  const modelsRepo = app.get(ModelsRepository, { strict: false });
  if (!requestedProvider) {
    return (await modelsRepo.findAll()).map(serializeLocalModel);
  }
  const provider = await resolveProviderByIdentifier(app, requestedProvider);
  if (!provider) throw new CliConfigError(`Provider "${requestedProvider}" not found.`, 'PROVIDER_NOT_FOUND');

  const models = await modelsRepo.findByProvider(provider.id);
  for (const model of models) model.provider = provider;
  return models.map(serializeLocalModel);
}

function writeModelsListOutput(global: CliGlobalOptions, io: CliIo, items: SerializedModelItem[]): void {
  if (isJsonOutput(global)) {
    writeJson(io, { models: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No models found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'PROVIDER', 'CONTEXT', 'TOOLS'],
      items.map((item) => [
        item.id,
        item.name,
        orDash(item.providerName),
        item.contextWindow ? String(item.contextWindow) : '-',
        item.supportsTools ? 'yes' : 'no',
      ]),
    )}\n`,
  );
}

async function handleModelsList(requestedProvider: string | undefined, global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => {
      const models = await client.modelRouter.queryModels.query();
      const filterKey = requestedProvider ? normalizeProviderLookup(requestedProvider) : null;
      const filtered = filterKey && requestedProvider ? models.filter((model) => matchesDaemonModelProvider(model, requestedProvider, filterKey)) : models;
      return filtered.map(serializeDaemonModel);
    },
    local: (runtime) => queryLocalModels(runtime.app, requestedProvider),
  });
  writeModelsListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

async function syncSingleProviderModels(app: INestApplicationContext, requestedProvider: string) {
  const provider = await resolveProviderByIdentifier(app, requestedProvider);
  if (!provider) throw new CliConfigError(`Provider "${requestedProvider}" not found.`, 'PROVIDER_NOT_FOUND');

  const modelSync = app.get(ModelSyncContract, { strict: false });
  try {
    await modelSync.seedModels(provider.id, { name: provider.name, baseUrl: provider.baseUrl, authFields: provider.authFields }, provider.apiKey);
    return { synced: 1, failed: [] as Array<{ provider: string; error: string }>, syncedAt: new Date().toISOString() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { synced: 0, failed: [{ provider: provider.name, error: message }], syncedAt: new Date().toISOString() };
  }
}

async function syncLocalModels(app: INestApplicationContext, requestedProvider?: string) {
  if (requestedProvider) return syncSingleProviderModels(app, requestedProvider);
  const result = await app.get(SyncAllModelsUseCase, { strict: false }).execute();
  await app
    .get(QueryModelsUseCase, { strict: false })
    .syncAccountModels(true)
    .catch(() => undefined);
  return { ...result, syncedAt: new Date().toISOString() };
}

function writeModelsSyncOutput(global: CliGlobalOptions, io: CliIo, syncResult: { synced: number; failed: Array<{ provider: string; error: string }> }): void {
  if (isJsonOutput(global)) {
    writeJson(io, syncResult);
    return;
  }
  io.stdoutWrite(`Synced models for ${syncResult.synced} provider(s); ${syncResult.failed.length} failed.\n`);
  for (const failure of syncResult.failed) {
    io.stderrWrite(`  [failed] ${failure.provider}: ${failure.error}\n`);
  }
}

async function handleModelsSync(requestedProvider: string | undefined, global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const syncResult = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: !requestedProvider ? (client) => client.providerRouter.syncAllModels.mutate() : undefined,
    local: (runtime) => syncLocalModels(runtime.app, requestedProvider),
  });
  writeModelsSyncOutput(global, io, syncResult);
  return CLI_EXIT_CODES.completed;
}

export async function handleModels(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, { provider: { type: 'string' } });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const requestedProvider = asString(values.provider);

  if (action === 'list') return handleModelsList(requestedProvider, global, io, options);
  if (action === 'sync') return handleModelsSync(requestedProvider, global, io, options);
  throw new CliConfigError(`Unknown models action "${action}". Expected one of: list, sync.`, 'UNKNOWN_SUBCOMMAND');
}
