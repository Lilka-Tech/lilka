import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { type ParseArgsConfig, parseArgs } from 'node:util';
import type { INestApplicationContext } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import type { DaemonOrLocalOptions } from '../../services/cli-daemon-client.service';
import { CliConfigError, type CliGlobalOptions, type CliIo, type CliOutputMode, type CliRuntimeHandle } from '../../types';

export const MANAGE_COMMANDS = ['projects', 'agents', 'lines', 'models', 'providers', 'skills', 'mcps', 'acps', 'doctor'] as const;

export type ManageCommandName = (typeof MANAGE_COMMANDS)[number];

export interface ManageCommandOptions {
  runtime?: CliRuntimeHandle;
  signal?: AbortSignal;
  endpointFile?: string;
}

export type ScopedArgValues = Record<string, string | boolean | Array<string | boolean> | undefined>;

const VALID_OUTPUT_MODES = new Set<CliOutputMode>(['text', 'json', 'ndjson']);
const TRUTHY_STRINGS = new Set(['true', '1', 'yes']);
const FALSY_STRINGS = new Set(['false', '0', 'no']);

const PROVIDER_NAME_ALIASES: Readonly<Record<string, string>> = {
  claude: 'anthropic',
  gemini: 'google',
  'google-ai': 'google',
};

type BooleanManageGlobalKey = 'ephemeral' | 'noHooks' | 'unrestrictedFs' | 'quiet' | 'help';

const MANAGE_BOOL_FLAGS: Readonly<Record<string, BooleanManageGlobalKey>> = {
  '--ephemeral': 'ephemeral',
  '--no-hooks': 'noHooks',
  '--unrestricted-fs': 'unrestrictedFs',
  '--quiet': 'quiet',
  '-q': 'quiet',
  '--help': 'help',
  '-h': 'help',
};

export function createFallbackIo(): CliIo {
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

export function buildDaemonOptions(global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): DaemonOrLocalOptions {
  return { global, existingRuntime: options.runtime, endpointFile: options.endpointFile, env: io.env };
}

export function isJsonOutput(global: CliGlobalOptions): boolean {
  return global.output === 'json' || global.output === 'ndjson';
}

export function writeJson(io: CliIo, payload: unknown): void {
  io.stdoutWrite(`${JSON.stringify(payload)}\n`);
}

export function orNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

export function orEmpty(value: string | null | undefined): string {
  return value ?? '';
}

export function orDash(value: string | null | undefined): string {
  return value || '-';
}

export function arrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

export function truncate(value: string | null | undefined, maxLen = 64): string {
  const clean = orEmpty(value).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1))}…`;
}

export function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => (row[index] ?? '').length)));
  const formatRow = (cols: string[]) => cols.map((col, idx) => col.padEnd(widths[idx] ?? 0)).join('  ');
  const separator = widths.map((width) => '-'.repeat(width)).join('  ');
  return [formatRow(headers), separator, ...rows.map(formatRow)].join('\n');
}

function parseManageOutputMode(raw: string | undefined, flagToken: string): CliOutputMode {
  if (raw === undefined) {
    throw new CliConfigError(`Option ${flagToken} requires a value.`, 'MISSING_OPTION_VALUE');
  }
  const normalized = raw.trim().toLowerCase() as CliOutputMode;
  if (!VALID_OUTPUT_MODES.has(normalized)) {
    throw new CliConfigError(`Invalid --output value "${raw}". Expected one of: text, json, ndjson.`, 'INVALID_OUTPUT_MODE');
  }
  return normalized;
}

function parseRequiredPathValue(raw: string | undefined, flagName: string): string {
  const trimmed = raw ? raw.trim() : '';
  if (!trimmed) {
    throw new CliConfigError(`Option ${flagName} requires a non-empty path.`, 'EMPTY_PATH_OPTION');
  }
  return resolve(trimmed);
}

const MANAGE_VALUE_FLAG_HANDLERS: Readonly<Record<string, (merged: CliGlobalOptions, raw: string | undefined, token: string) => void>> = {
  '--output': (merged, raw, token) => {
    merged.output = parseManageOutputMode(raw, token);
  },
  '-o': (merged, raw, token) => {
    merged.output = parseManageOutputMode(raw, token);
  },
  '--data-dir': (merged, raw) => {
    merged.dataDir = parseRequiredPathValue(raw, '--data-dir');
  },
  '--agents-home': (merged, raw) => {
    merged.agentsHome = parseRequiredPathValue(raw, '--agents-home');
  },
};

function splitFlagToken(token: string, rawArgs: string[], index: number): { flagName: string; rawValue: string | undefined; consumedNext: boolean } {
  const eqIndex = token.indexOf('=');
  if (eqIndex !== -1) {
    return { flagName: token.slice(0, eqIndex), rawValue: token.slice(eqIndex + 1), consumedNext: false };
  }
  return { flagName: token, rawValue: rawArgs[index + 1], consumedNext: true };
}

function tryConsumeManageGlobalFlag(token: string, rawArgs: string[], index: number, merged: CliGlobalOptions): number | null {
  const boolKey = MANAGE_BOOL_FLAGS[token];
  if (boolKey) {
    merged[boolKey] = true;
    return index;
  }
  const { flagName, rawValue, consumedNext } = splitFlagToken(token, rawArgs, index);
  const handler = MANAGE_VALUE_FLAG_HANDLERS[flagName];
  if (!handler) return null;
  handler(merged, rawValue, token);
  return consumedNext ? index + 1 : index;
}

export function extractGlobalFlagsFromArgs(rawArgs: string[], baseGlobal: CliGlobalOptions): { remainingArgs: string[]; global: CliGlobalOptions } {
  const merged: CliGlobalOptions = { ...baseGlobal };
  const remaining: string[] = [];

  for (let index = 0; index < rawArgs.length; index += 1) {
    const token = rawArgs[index];
    if (token === '--') {
      remaining.push(...rawArgs.slice(index));
      break;
    }
    const nextIndex = tryConsumeManageGlobalFlag(token, rawArgs, index, merged);
    if (nextIndex !== null) index = nextIndex;
    else remaining.push(token);
  }

  return { remainingArgs: remaining, global: merged };
}

export function parseScopedArgs(args: string[], options: NonNullable<ParseArgsConfig['options']>): { values: ScopedArgValues; positionals: string[] } {
  try {
    const parsed = parseArgs({ args, options, allowPositionals: true, strict: true });
    return { values: parsed.values as ScopedArgValues, positionals: [...parsed.positionals] };
  } catch (error) {
    throw new CliConfigError(error instanceof Error ? error.message : String(error), 'PARSE_ARGS_ERROR');
  }
}

function parseSingleEnvPair(entry: string): [string, string] {
  const eqIndex = entry.indexOf('=');
  if (eqIndex <= 0) {
    throw new CliConfigError(`Invalid --env entry "${entry}". Expected KEY=VALUE.`, 'INVALID_ENV_ENTRY');
  }
  const key = entry.slice(0, eqIndex).trim();
  if (!key) {
    throw new CliConfigError(`Invalid --env entry "${entry}". Key must not be empty.`, 'INVALID_ENV_ENTRY');
  }
  return [key, entry.slice(eqIndex + 1)];
}

export function parseKeyValuePairs(entries: string[] | undefined): Record<string, string> | undefined {
  if (!entries || entries.length === 0) return undefined;
  const result: Record<string, string> = {};
  for (const entry of entries) {
    const [key, value] = parseSingleEnvPair(entry);
    result[key] = value;
  }
  return result;
}

function parsePositiveIntegerOrThrow(trimmed: string, raw: string, flagName: string): number {
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new CliConfigError(`Invalid ${flagName} value "${raw}". Expected a positive integer.`, 'INVALID_INTEGER');
  }
  return value;
}

export function parsePositiveInt(raw: string | undefined, flagName: string): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new CliConfigError(`Invalid ${flagName} value "${raw}". Expected a positive integer.`, 'INVALID_INTEGER');
  }
  return parsePositiveIntegerOrThrow(trimmed, raw, flagName);
}

export function parseBooleanString(raw: string | undefined, flagName: string): boolean | undefined {
  if (raw === undefined) return undefined;
  const lowered = raw.trim().toLowerCase();
  if (TRUTHY_STRINGS.has(lowered)) return true;
  if (FALSY_STRINGS.has(lowered)) return false;
  throw new CliConfigError(`Invalid ${flagName} value "${raw}". Expected true or false.`, 'INVALID_BOOLEAN');
}

export function normalizeProviderLookup(raw: string): string {
  const lowered = raw.trim().toLowerCase();
  return PROVIDER_NAME_ALIASES[lowered] ?? lowered;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function asString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

export function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  return typeof value === 'string' ? [value] : [];
}

export function formatDateIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

async function matchesProjectPath(folderPath: string | null | undefined, canonicalCandidate: string | null): Promise<boolean> {
  if (!canonicalCandidate || !folderPath) return false;
  const projectPath = await realpath(folderPath).catch(() => resolve(folderPath));
  return projectPath === canonicalCandidate;
}

function matchesProjectIdOrName(project: ProjectEntity, identifier: string, lowered: string): boolean {
  return project.id === identifier || project.name.toLowerCase() === lowered;
}

export async function resolveProjectByIdentifier(app: INestApplicationContext, identifier: string): Promise<ProjectEntity | null> {
  const projects = await app.get(ProjectRepository, { strict: false }).findAll();
  const lowered = identifier.trim().toLowerCase();
  const canonicalCandidate = await realpath(resolve(identifier)).catch(() => null);

  for (const project of projects) {
    if (matchesProjectIdOrName(project, identifier, lowered)) return project;
    if (await matchesProjectPath(project.localFolderPath, canonicalCandidate)) return project;
  }
  return null;
}

export function matchesNamedIdentifier(item: { id: string; name: string }, identifier: string, lowered: string, slug: string): boolean {
  return item.id === identifier || item.name.toLowerCase() === lowered || toDotAgentsSlug(item.name) === slug;
}

export async function resolveAgentByIdentifier(app: INestApplicationContext, identifier: string): Promise<AgentEntity | null> {
  const agents = await app.get(QueryAgentsUseCase, { strict: false }).execute();
  const lowered = identifier.trim().toLowerCase();
  const slug = toDotAgentsSlug(identifier);
  return agents.find((agent) => matchesNamedIdentifier(agent, identifier, lowered, slug)) ?? null;
}

export async function resolveModelByIdentifier(app: INestApplicationContext, identifier: string): Promise<ModelEntity | null> {
  const models = await app.get(ModelsRepository, { strict: false }).findAll();
  const lowered = identifier.trim().toLowerCase();
  return models.find((model) => model.id === identifier || model.name.toLowerCase() === lowered) ?? null;
}

export async function resolveProviderByIdentifier(app: INestApplicationContext, identifier: string): Promise<ProviderEntity | null> {
  const providers = await app.get(QueryProvidersUseCase, { strict: false }).execute();
  const normalized = normalizeProviderLookup(identifier);
  return providers.find((provider) => provider.id === identifier || provider.name.toLowerCase() === normalized) ?? null;
}

function resolveProviderHasApiKey(provider: { apiKey?: string | null; hasApiKey?: boolean }): boolean {
  if (typeof provider.hasApiKey === 'boolean') return provider.hasApiKey;
  return Boolean(provider.apiKey && provider.apiKey.trim());
}

export function serializeProvider(provider: {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string | null;
  hasApiKey?: boolean;
  configurationRequired?: boolean;
  billingMode?: string;
  credentials?: Array<{ id: string; name: string }> | null;
}) {
  return {
    id: provider.id,
    name: provider.name,
    baseUrl: provider.baseUrl,
    hasApiKey: resolveProviderHasApiKey(provider),
    configurationRequired: Boolean(provider.configurationRequired),
    billingMode: provider.billingMode ?? 'unknown',
    credentialsCount: arrayLength(provider.credentials),
  };
}

function serializeAgentModel(model: { id: string; name: string } | null | undefined): { id: string; name: string } | null {
  return model ? { id: model.id, name: model.name } : null;
}

export function serializeAgentSummary(agent: {
  id: string;
  name: string;
  type: string;
  scopeType?: string;
  scopeProjectId?: string | null;
  description?: string | null;
  systemPrompt?: string | null;
  model?: { id: string; name: string } | null;
  executionSequence?: unknown[];
}) {
  return {
    id: agent.id,
    name: agent.name,
    type: agent.type,
    scopeType: agent.scopeType ?? 'global',
    scopeProjectId: orNull(agent.scopeProjectId),
    description: orEmpty(agent.description),
    systemPrompt: orNull(agent.systemPrompt),
    model: serializeAgentModel(agent.model),
    executionSequenceLength: arrayLength(agent.executionSequence),
  };
}

export function requirePositional(positionals: string[], index: number, usage: string): string {
  const value = positionals[index];
  if (!value) throw new CliConfigError(`Usage: ${usage}`, 'MISSING_ARGUMENT');
  return value;
}

export async function resolveOptionalProjectId(app: INestApplicationContext, requestedProject?: string): Promise<string | undefined> {
  if (!requestedProject) return undefined;
  const project = await resolveProjectByIdentifier(app, requestedProject);
  if (!project) throw new CliConfigError(`Project "${requestedProject}" not found.`, 'PROJECT_NOT_FOUND');
  return project.id;
}
