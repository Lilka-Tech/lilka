import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import type { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ExecutionTraceService, type FullExecutionExport } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { formatDurationMs, TerminalStreamRenderer, type TerminalTurnSummary } from '../output/terminal-renderer';
import { CliInteractivePromptService, formatReplSlashHelp, type ParsedSlashCommand } from '../services/cli-interactive-prompt.service';
import { bootstrapCliProviderAndModel } from '../services/cli-provider-bootstrap.service';
import { CLI_EXIT_CODES, CliConfigError, CliError, type CliGlobalOptions, type CliProviderOptions } from '../types';

const POST_ABORT_GRACE_MS = 2_000;

export interface CliChatIo {
  stdin?: NodeJS.ReadableStream;
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  isTTY?: boolean;
}

export interface CliChatOptions extends CliGlobalOptions, CliProviderOptions {
  cwd: string;
  agent?: string;
  continueConversation: boolean;
  resumeConversationId?: string;
  showReasoning: boolean;
  traceOut?: string;
}

interface ChatTurnTraceRecord {
  turnNumber: number;
  prompt: string;
  conversationId: string;
  runId: string;
  traceId: string | null;
  agentId: string;
  provider: string | null;
  model: string | null;
  status: 'completed' | 'cancelled' | 'error';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  finalText: string;
  error: string | null;
  summary: TerminalTurnSummary;
  modelCalls: unknown[];
  events: unknown[];
}

interface ActiveRunControl {
  runId: UUID;
  conversationId: UUID;
  cancelled: boolean;
  subController: AbortController;
  promptController: AbortController;
  graceTimer?: ReturnType<typeof setTimeout>;
}

interface EnvIsolationHandle {
  ephemeralDir: string | null;
  restoreEnv(): void;
}

export function formatChatHelp(): string {
  return [
    'Usage: lilka chat [options]',
    '',
    'Start an interactive multi-turn developer REPL session against a local workspace.',
    '',
    'Session options:',
    '  --cwd <path>                     Workspace directory (defaults to current working directory)',
    '  --agent <slug|id>                Target agent name, slug, or ID (defaults to linked project lilkagent, else global lilkagent)',
    '  --continue [conversationId]      Resume the latest project conversation or a specific conversation ID',
    '  --resume [conversationId]        Alias for --continue',
    '  --show-reasoning                 Display streamed reasoning deltas instead of collapsed indicator',
    '  --trace-out <path>               Write multi-turn session execution trace JSON to <path>',
    '',
    'Provider & model options:',
    '  --provider <name>                Provider name (anthropic, openai, deepseek, google, openrouter, custom)',
    '  --model <name>                   Model identifier to upsert and bind for this session',
    '  --base-url <url>                 Override provider base URL (OpenAI-compatible custom endpoints)',
    '  --api-key-env <VAR>              Environment variable name containing the API key',
    '  --api-key <key>                  API key literal',
    '',
    'Isolation options:',
    '  --ephemeral                      Use an isolated temporary state directory cleaned up on exit',
    '  --data-dir <path>                Override LILKA_DATA_DIR and SQLite database directory',
    '  --agents-home <path>             Override LILKA_AGENTS_HOME',
    '  --no-hooks                       Disable default background LLM hooks',
    '  --unrestricted-fs                Allow filesystem tools to access paths outside the workspace',
    '  -q, --quiet                      Suppress non-essential banner/status messages',
    '  -h, --help                       Show this help message',
    '',
    formatReplSlashHelp(),
    '',
  ].join('\n');
}

function readOptionValue(subArgs: string[], index: number, flag: string, inlineValue?: string): { value: string; nextIndex: number } {
  if (inlineValue !== undefined) {
    if (!inlineValue.trim() && flag !== '--api-key') {
      throw new CliConfigError(`Option ${flag} must not be empty.`, 'EMPTY_OPTION_VALUE');
    }
    return { value: inlineValue, nextIndex: index };
  }
  const next = subArgs[index + 1];
  if (next === undefined) {
    throw new CliConfigError(`Option ${flag} requires a value.`, 'MISSING_OPTION_VALUE');
  }
  if (!next.trim() && flag !== '--api-key') {
    throw new CliConfigError(`Option ${flag} must not be empty.`, 'EMPTY_OPTION_VALUE');
  }
  return { value: next, nextIndex: index + 1 };
}

type ChatBoolOptionKey = 'help' | 'quiet' | 'ephemeral' | 'noHooks' | 'unrestrictedFs' | 'showReasoning';

const CHAT_BOOL_FLAG_MAP: Readonly<Record<string, ChatBoolOptionKey>> = {
  '-h': 'help',
  '--help': 'help',
  '-q': 'quiet',
  '--quiet': 'quiet',
  '--ephemeral': 'ephemeral',
  '--no-hooks': 'noHooks',
  '--unrestricted-fs': 'unrestrictedFs',
  '--show-reasoning': 'showReasoning',
};

const CHAT_VALUE_FLAG_APPLIERS: Readonly<Record<string, (options: CliChatOptions, value: string) => void>> = {
  '--cwd': (options, value) => {
    options.cwd = resolve(value.trim());
  },
  '--agent': (options, value) => {
    options.agent = value.trim();
  },
  '--provider': (options, value) => {
    options.provider = value.trim();
  },
  '--model': (options, value) => {
    options.model = value.trim();
  },
  '--base-url': (options, value) => {
    options.baseUrl = value.trim();
  },
  '--api-key-env': (options, value) => {
    options.apiKeyEnv = value.trim();
  },
  '--api-key': (options, value) => {
    options.apiKey = value;
  },
  '--trace-out': (options, value) => {
    options.traceOut = resolve(value.trim());
  },
  '--data-dir': (options, value) => {
    options.dataDir = resolve(value.trim());
  },
  '--agents-home': (options, value) => {
    options.agentsHome = resolve(value.trim());
  },
};

function applyContinueOption(options: CliChatOptions, subArgs: string[], index: number, flag: string, inlineValue?: string): number {
  options.continueConversation = true;
  if (inlineValue !== undefined) {
    const trimmed = inlineValue.trim();
    if (!trimmed) {
      throw new CliConfigError(`Option ${flag} must not have an empty conversation ID.`, 'INVALID_CONVERSATION_ID');
    }
    options.resumeConversationId = trimmed;
    return index;
  }
  const peek = subArgs[index + 1];
  if (peek !== undefined && !peek.startsWith('-')) {
    options.resumeConversationId = peek.trim();
    return index + 1;
  }
  return index;
}

function applyChatFlagToken(options: CliChatOptions, subArgs: string[], index: number): number {
  const token = subArgs[index];
  const eqIdx = token.indexOf('=');
  const flag = eqIdx === -1 ? token : token.slice(0, eqIdx);
  const inlineValue = eqIdx === -1 ? undefined : token.slice(eqIdx + 1);

  const boolKey = CHAT_BOOL_FLAG_MAP[flag];
  if (boolKey) {
    options[boolKey] = true;
    return index;
  }
  if (flag === '--continue' || flag === '--resume') {
    return applyContinueOption(options, subArgs, index, flag, inlineValue);
  }
  const applyValue = CHAT_VALUE_FLAG_APPLIERS[flag];
  if (!applyValue) {
    throw new CliConfigError(`Unknown option "${flag}" for chat. Run "lilka chat --help" for usage.`, 'UNKNOWN_CHAT_OPTION');
  }
  const { value, nextIndex } = readOptionValue(subArgs, index, flag, inlineValue);
  applyValue(options, value);
  return nextIndex;
}

export function parseChatArgs(subArgs: string[], global: CliGlobalOptions, defaultCwd = process.cwd()): CliChatOptions {
  const options: CliChatOptions = {
    ...global,
    cwd: resolve(defaultCwd),
    continueConversation: false,
    showReasoning: false,
  };

  for (let i = 0; i < subArgs.length; i++) {
    const token = subArgs[i];
    if (token === '--') {
      const rest = subArgs.slice(i + 1);
      if (rest.length > 0) {
        throw new CliConfigError(`Unexpected positional arguments for chat: ${rest.join(' ')}`, 'UNEXPECTED_POSITIONALS');
      }
      break;
    }
    if (!token.startsWith('-')) {
      throw new CliConfigError(`Unexpected positional argument "${token}" for chat. Run "lilka chat --help" for usage.`, 'UNEXPECTED_POSITIONALS');
    }
    i = applyChatFlagToken(options, subArgs, i);
  }

  return options;
}

function resolveBundledHarnessNativePath(): string | null {
  const moduleDir = __dirname;
  const candidates = [resolve(moduleDir, '../../native/harness-fs.node'), resolve(moduleDir, '../../../output/native/harness-fs/harness-fs.node')];
  return candidates.find(existsSync) ?? null;
}

const CHAT_ISOLATED_ENV_KEYS = [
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

async function configureChatEphemeralPaths(): Promise<string> {
  const ephemeralDir = await mkdtemp(join(tmpdir(), 'lilka-chat-'));
  process.env.LILKA_DATA_DIR = join(ephemeralDir, 'data');
  process.env.LILKA_DATABASE_PATH = join(ephemeralDir, 'data', 'lilka.db');
  process.env.LILKA_AGENTS_HOME = join(ephemeralDir, 'agents');
  process.env.LILKA_MEMORY_USER_ROOT = join(ephemeralDir, 'memory', 'users');
  process.env.LILKA_MEMORY_PROJECT_ROOT = join(ephemeralDir, 'memory', 'projects');
  return ephemeralDir;
}

function applyChatRuntimeEnvFlags(options: CliChatOptions): void {
  if (options.dataDir) {
    process.env.LILKA_DATA_DIR = options.dataDir;
    process.env.LILKA_DATABASE_PATH = join(options.dataDir, 'lilka.db');
  }
  if (options.agentsHome) process.env.LILKA_AGENTS_HOME = options.agentsHome;

  process.env.LILKA_HEADLESS = 'true';
  process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
  process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE = 'true';
  process.env.LILKA_COMPACT_LOGS = 'true';

  if (options.noHooks) process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
  if (options.unrestrictedFs) process.env.LILKA_CLI_UNRESTRICTED_FS = 'true';
  if (!process.env.LILKA_LOG_LEVEL) process.env.LILKA_LOG_LEVEL = 'silent';
}

async function applyChatEnvIsolation(options: CliChatOptions): Promise<EnvIsolationHandle> {
  const previous = new Map<string, string | undefined>();
  for (const key of CHAT_ISOLATED_ENV_KEYS) {
    previous.set(key, process.env[key]);
  }

  const ephemeralDir = options.ephemeral ? await configureChatEphemeralPaths() : null;
  applyChatRuntimeEnvFlags(options);

  if (!process.env.LILKA_HARNESS_FS_PATH?.trim()) {
    const nativePath = resolveBundledHarnessNativePath();
    if (nativePath) process.env.LILKA_HARNESS_FS_PATH = nativePath;
  }

  return {
    ephemeralDir,
    restoreEnv() {
      for (const [key, value] of previous.entries()) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

function findGlobalLilkagent(agents: AgentEntity[]): AgentEntity | undefined {
  const target = LILKAGENT_NAME.toLowerCase();
  return agents.find((agent) => !agent.scopeProjectId && agent.name.toLowerCase() === target);
}

async function ensureGlobalLilkagentForChat(app: INestApplicationContext, allAgents: AgentEntity[]): Promise<AgentEntity | undefined> {
  const existing = findGlobalLilkagent(allAgents);
  if (existing) return existing;

  await app.get(GlobalDefaultAgentSeed, { strict: false })?.runBootstrap();
  await app.get(WorkspaceToolsPermissionsSeed, { strict: false })?.seedPermissions();
  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const refreshed = queryAgents ? await queryAgents.execute() : [];
  return findGlobalLilkagent(refreshed);
}

async function seedResolvedChatLilkagentPermissions(app: INestApplicationContext, projectId: string): Promise<void> {
  const permsSeed = app.get(WorkspaceToolsPermissionsSeed, { strict: false });
  if (!permsSeed) return;
  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const projectAgents = queryAgents ? await queryAgents.execute(projectId as UUID) : [];
  const projectLilkagent = projectAgents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
  if (projectLilkagent) {
    await permsSeed.seedPermissions(projectLilkagent.id);
    return;
  }
  const allAgents = queryAgents ? await queryAgents.execute() : [];
  const globalLilkagent = await ensureGlobalLilkagentForChat(app, allAgents);
  await permsSeed.seedPermissions(globalLilkagent?.id);
}

async function resolveOrCreateProject(app: INestApplicationContext, canonicalCwd: string): Promise<ProjectEntity> {
  const projectRepo = app.get(ProjectRepository, { strict: false });
  const existingProjects = await projectRepo.findAll();

  for (const project of existingProjects) {
    const folderPath = project.localFolderPath;
    if (!folderPath) continue;
    const candidatePath = await realpath(folderPath).catch(() => resolve(folderPath));
    if (candidatePath === canonicalCwd) {
      await seedResolvedChatLilkagentPermissions(app, project.id);
      return project;
    }
  }

  const existingNames = new Set(existingProjects.map((project) => project.name.toLowerCase()));
  const baseName = (basename(canonicalCwd) || 'cli-project').slice(0, 88);
  let projectName = baseName;
  let suffix = 2;
  while (existingNames.has(projectName.toLowerCase())) {
    projectName = `${baseName.slice(0, 80)}-${suffix}`;
    suffix += 1;
  }

  const createProject = app.get(CreateProjectUseCase, { strict: false });
  const [created, error] = await createProject.execute({ name: projectName, localFolderPath: canonicalCwd });
  if (error || !created) {
    throw error ?? new Error(`Failed to create project for workspace ${canonicalCwd}`);
  }

  await seedResolvedChatLilkagentPermissions(app, created.id);
  return created;
}

function findRequestedChatAgent(projectAgents: AgentEntity[], globalAgents: AgentEntity[], allAgents: AgentEntity[], requestedAgent: string): AgentEntity {
  const lowered = requestedAgent.toLowerCase();
  const slug = toDotAgentsSlug(requestedAgent);
  const match = (list: AgentEntity[]) =>
    list.find((agent) => agent.id === requestedAgent || agent.name.toLowerCase() === lowered || toDotAgentsSlug(agent.name) === slug);
  const found = match(projectAgents) ?? match(globalAgents) ?? match(allAgents);
  if (!found) {
    throw new CliConfigError(`Agent "${requestedAgent}" not found.`, 'AGENT_NOT_FOUND');
  }
  return found;
}

async function resolveTargetAgent(app: INestApplicationContext, projectId: string, requestedAgent?: string): Promise<AgentEntity> {
  const queryAgents = app.get(QueryAgentsUseCase, { strict: false });
  const projectAgents = await queryAgents.execute(projectId as UUID);
  const allAgents = await queryAgents.execute();
  const globalAgents = allAgents.filter((agent) => !agent.scopeProjectId);

  if (requestedAgent) {
    return findRequestedChatAgent(projectAgents, globalAgents, allAgents, requestedAgent);
  }

  const projectLilkagent = projectAgents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
  if (projectLilkagent) return projectLilkagent;

  const globalLilkagent = await ensureGlobalLilkagentForChat(app, allAgents);
  const resolved = globalLilkagent ?? projectAgents[0] ?? globalAgents[0] ?? allAgents[0];
  if (!resolved) {
    throw new CliConfigError('No target agent is available in the runtime.', 'AGENT_NOT_FOUND');
  }
  return resolved;
}

async function ensureAgentHasModelConfigured(app: INestApplicationContext, agent: AgentEntity, model: ModelEntity): Promise<void> {
  const hasConfiguredBackend = Boolean((agent.executionSequence && agent.executionSequence.length > 0) || agent.model || agent.acpProvider || agent.acpCommand);
  if (hasConfiguredBackend) return;
  const updateAgent = app.get(UpdateAgentUseCase, { strict: false });
  await updateAgent.execute(
    agent.id,
    {
      modelId: model.id,
      executionSequence: [{ type: 'model', id: model.id }],
    },
    { nativeIdentityMigration: true },
  );
}

async function resolveResumedConversation(app: INestApplicationContext, projectId: UUID, options: CliChatOptions): Promise<ConversationEntity | null> {
  if (!options.continueConversation) return null;
  const conversationRepo = app.get(ConversationRepository, { strict: false });

  if (options.resumeConversationId) {
    try {
      return await conversationRepo.findConversationMetadataById(options.resumeConversationId as UUID);
    } catch {
      throw new CliConfigError(`Conversation "${options.resumeConversationId}" not found.`, 'CONVERSATION_NOT_FOUND');
    }
  }

  const projectConversations = await conversationRepo.findAllByProjectId(projectId, { limit: 25 });
  const candidate =
    projectConversations.find((conv) => !conv.archived && conv.kind === ConversationKind.AGENT) ??
    projectConversations.find((conv) => !conv.archived) ??
    projectConversations[0] ??
    null;

  return candidate;
}

async function resolveConversationTraceId(app: INestApplicationContext, runId: string, conversationId: string): Promise<string | null> {
  const dataSource = app.get(DataSource, { strict: false });
  if (!dataSource) return null;
  const traces = dataSource.getRepository(ExecutionTraceEntity);
  const byRun = await traces.findOne({ where: { generationRunId: runId }, order: { createdAt: 'DESC' } });
  if (byRun) return byRun.id;
  const byConversation = await traces.findOne({ where: { conversationId }, order: { createdAt: 'DESC' } });
  return byConversation?.id ?? null;
}

async function tryFindModelByName(
  modelsRepo: ModelsRepository,
  name: string | undefined,
  currentProvider: ProviderEntity | null,
): Promise<{ provider: ProviderEntity | null; model: ModelEntity } | null> {
  if (!name) return null;
  const found = await modelsRepo.findByNameWithProvider(name);
  return found ? { provider: found.provider ?? currentProvider, model: found } : null;
}

async function tryBootstrapSwitchedModel(
  app: INestApplicationContext,
  providerOptions: CliProviderOptions,
): Promise<{ provider: ProviderEntity | null; model: ModelEntity } | null> {
  const bootstrapped = await bootstrapCliProviderAndModel(app, providerOptions);
  return bootstrapped?.model ? { provider: bootstrapped.provider, model: bootstrapped.model } : null;
}

function buildExplicitProviderSwitchOptions(
  provider: string,
  model: string,
  currentProvider: ProviderEntity | null,
  baseOptions: CliChatOptions,
): CliProviderOptions {
  const sameProvider = provider.toLowerCase() === currentProvider?.name.toLowerCase();
  return {
    provider,
    model,
    baseUrl: sameProvider ? (baseOptions.baseUrl ?? currentProvider?.baseUrl) : undefined,
    apiKeyEnv: baseOptions.apiKeyEnv,
    apiKey: sameProvider ? baseOptions.apiKey : undefined,
  };
}

async function tryResolveFallbackSwitchModel(
  app: INestApplicationContext,
  targetModelName: string,
  currentProvider: ProviderEntity | null,
  baseOptions: CliChatOptions,
): Promise<{ provider: ProviderEntity | null; model: ModelEntity } | null> {
  const provider = currentProvider ? currentProvider.name : baseOptions.provider;
  const baseUrl = baseOptions.baseUrl ?? (currentProvider ? currentProvider.baseUrl : undefined);
  return tryBootstrapSwitchedModel(app, {
    provider,
    model: targetModelName,
    baseUrl,
    apiKeyEnv: baseOptions.apiKeyEnv,
    apiKey: baseOptions.apiKey,
  });
}

async function tryResolveExplicitProviderSwitch(
  app: INestApplicationContext,
  command: Extract<ParsedSlashCommand, { kind: 'model' }>,
  currentProvider: ProviderEntity | null,
  baseOptions: CliChatOptions,
): Promise<{ provider: ProviderEntity | null; model: ModelEntity } | null> {
  if (!command.provider || !command.model) return null;
  return tryBootstrapSwitchedModel(app, buildExplicitProviderSwitchOptions(command.provider, command.model, currentProvider, baseOptions));
}

async function resolveTargetSwitchModel(
  app: INestApplicationContext,
  modelsRepo: ModelsRepository,
  targetModelName: string,
  currentProvider: ProviderEntity | null,
  baseOptions: CliChatOptions,
): Promise<{ provider: ProviderEntity | null; model: ModelEntity } | null> {
  const existing = await tryFindModelByName(modelsRepo, targetModelName, currentProvider);
  if (existing) return existing;
  return tryResolveFallbackSwitchModel(app, targetModelName, currentProvider, baseOptions);
}

async function switchActiveModel(
  app: INestApplicationContext,
  command: Extract<ParsedSlashCommand, { kind: 'model' }>,
  currentProvider: ProviderEntity | null,
  baseOptions: CliChatOptions,
): Promise<{ provider: ProviderEntity | null; model: ModelEntity }> {
  const modelsRepo = app.get(ModelsRepository, { strict: false });

  const exactMatch = await tryFindModelByName(modelsRepo, command.raw, currentProvider);
  if (exactMatch) return exactMatch;

  const explicit = await tryResolveExplicitProviderSwitch(app, command, currentProvider, baseOptions);
  if (explicit) return explicit;

  const targetModelName = command.model ?? command.raw;
  if (!targetModelName) {
    throw new CliConfigError('Model name is required.', 'MISSING_MODEL');
  }

  const resolved = await resolveTargetSwitchModel(app, modelsRepo, targetModelName, currentProvider, baseOptions);
  if (resolved) return resolved;

  throw new CliConfigError(`Unable to resolve model "${command.raw ?? targetModelName}".`, 'MODEL_NOT_FOUND');
}

function errorToString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  if (value && typeof value === 'object' && 'message' in value && typeof (value as { message?: unknown }).message === 'string') {
    return (value as { message: string }).message;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

async function writeSessionTraceFile(
  traceOutPath: string,
  meta: {
    cwd: string;
    projectId: string;
    conversationId: string | null;
    agentId: string;
    provider: string | null;
    model: string | null;
    startedAt: string;
  },
  turns: ChatTurnTraceRecord[],
): Promise<void> {
  await mkdir(dirname(traceOutPath), { recursive: true });
  const payload = {
    schemaVersion: 1,
    kind: 'chat-repl',
    ...meta,
    updatedAt: new Date().toISOString(),
    turnCount: turns.length,
    turns,
  };
  await writeFile(traceOutPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function formatTraceSummaryOutput(lastTurn: ChatTurnTraceRecord): string {
  const { summary } = lastTurn;
  const lines = [
    'Last turn trace:',
    `  conversationId: ${lastTurn.conversationId}`,
    `  runId: ${lastTurn.runId}`,
    `  traceId: ${lastTurn.traceId ?? '(none)'}`,
    `  status: ${lastTurn.status}`,
    `  model: ${lastTurn.model ?? '(default)'}`,
    `  duration: ${formatDurationMs(lastTurn.durationMs)}`,
    `  tokens: in=${summary.usage.inputTokens} cached=${summary.usage.cachedInputTokens} out=${summary.usage.outputTokens} reasoning=${summary.usage.reasoningTokens} total=${summary.usage.totalTokens}`,
    `  tools: calls=${summary.toolCallCount} errors=${summary.toolErrorCount}`,
  ];
  for (const call of summary.toolCalls) {
    const statusMark = call.ok === false ? '✗' : '✓';
    const dur = call.durationMs !== undefined ? ` (${formatDurationMs(call.durationMs)})` : '';
    const detail = call.summary ? ` — ${call.summary}` : '';
    lines.push(`    ${statusMark} ${call.toolName}(${call.compactArgs})${dur}${detail}`);
  }
  return lines.join('\n');
}

interface ChatSigintState {
  activeRun: ActiveRunControl | null;
  idlePromptController: AbortController | null;
  idleInterrupted: boolean;
  runServiceRef: ConversationGenerationRunService | null;
}

interface ChatSessionState {
  app: INestApplicationContext;
  options: CliChatOptions;
  canonicalCwd: string;
  project: ProjectEntity;
  renderer: TerminalStreamRenderer;
  promptService: CliInteractivePromptService;
  createConversation: CreateConversationUseCase;
  runService: ConversationGenerationRunService;
  acpCoordinator: AcpUserPromptCoordinator | null;
  traceService: ExecutionTraceService | null;
  queryAgents: QueryAgentsUseCase;
  activeProvider: ProviderEntity | null;
  activeModel: ModelEntity | null;
  activeAgent: AgentEntity;
  conversationId: UUID | null;
  turnCount: number;
  lastTurnTrace: ChatTurnTraceRecord | null;
  sessionTurns: ChatTurnTraceRecord[];
  sessionStartedAt: string;
}

function createChatSigintHandler(sigintState: ChatSigintState): () => void {
  return () => {
    const target = sigintState.activeRun;
    if (!target) {
      sigintState.idleInterrupted = true;
      sigintState.idlePromptController?.abort();
      return;
    }
    if (target.cancelled) return;
    target.cancelled = true;
    target.promptController.abort();
    void sigintState.runServiceRef?.cancel({ runId: target.runId, conversationId: target.conversationId }).catch(() => undefined);
    target.graceTimer = setTimeout(() => target.subController.abort(), POST_ABORT_GRACE_MS);
    target.graceTimer.unref?.();
  };
}

function resolveDisplayModelName(state: ChatSessionState): string {
  if (state.activeModel) return state.activeModel.name;
  return state.activeAgent.model ? state.activeAgent.model.name : 'agent-default';
}

function resolveDisplayProviderName(state: ChatSessionState): string {
  if (state.activeProvider) return state.activeProvider.name;
  if (state.activeModel?.provider) return state.activeModel.provider.name;
  return state.activeAgent.model?.provider?.name ?? 'default';
}

function writeChatSessionBanner(state: ChatSessionState, isTTY: boolean): void {
  if (state.options.quiet) return;
  state.renderer.writeInfo(`Lilka chat — project: ${state.project.name} | agent: ${state.activeAgent.name} | model: ${resolveDisplayModelName(state)}`);
  if (state.conversationId) {
    const plural = state.turnCount === 1 ? '' : 's';
    state.renderer.writeInfo(`Resumed conversation ${state.conversationId} (${state.turnCount} prior turn${plural})`);
  } else if (state.options.continueConversation) {
    state.renderer.writeInfo('No prior conversation found for this project; starting a new conversation.');
  }
  if (isTTY) {
    state.renderer.writeInfo('Type /help for commands, /exit to quit.');
  }
}

async function handleAgentSlashCommand(state: ChatSessionState, target?: string): Promise<'continue'> {
  if (!target) {
    const projectAgents = await state.queryAgents.execute(state.project.id as UUID).catch(() => [] as AgentEntity[]);
    state.renderer.writeLine(`Active agent: ${state.activeAgent.name} (${state.activeAgent.id})`);
    if (projectAgents.length > 0) {
      state.renderer.writeLine(`Available project agents: ${projectAgents.map((agent) => agent.name).join(', ')}`);
    }
    return 'continue';
  }
  try {
    state.activeAgent = await resolveTargetAgent(state.app, state.project.id, target);
    if (state.activeModel) {
      await ensureAgentHasModelConfigured(state.app, state.activeAgent, state.activeModel);
    }
    state.renderer.writeInfo(`Switched active agent to ${state.activeAgent.name} (${state.activeAgent.id}).`);
  } catch (error) {
    state.renderer.writeError(`Error: ${errorToString(error)}`);
  }
  return 'continue';
}

async function handleModelSlashCommand(state: ChatSessionState, command: Extract<ParsedSlashCommand, { kind: 'model' }>): Promise<'continue'> {
  if (!command.raw) {
    state.renderer.writeLine(`Active model: ${resolveDisplayProviderName(state)}/${resolveDisplayModelName(state)}`);
    return 'continue';
  }
  try {
    const switched = await switchActiveModel(state.app, command, state.activeProvider, state.options);
    state.activeProvider = switched.provider;
    state.activeModel = switched.model;
    await ensureAgentHasModelConfigured(state.app, state.activeAgent, state.activeModel);
    const label = state.activeProvider ? `${state.activeProvider.name}/${state.activeModel.name}` : state.activeModel.name;
    state.renderer.writeInfo(`Switched active model to ${label}.`);
  } catch (error) {
    state.renderer.writeError(`Error: ${errorToString(error)}`);
  }
  return 'continue';
}

function handleHistorySlashCommand(state: ChatSessionState): 'continue' {
  const idLabel = state.conversationId ?? '(none — not started yet)';
  const modelLabel = state.activeModel?.name ?? state.activeAgent.model?.name ?? 'agent-default';
  state.renderer.writeLine(`Conversation: ${idLabel}`);
  state.renderer.writeLine(`Turns: ${state.turnCount} | Agent: ${state.activeAgent.name} | Model: ${modelLabel}`);
  return 'continue';
}

const SLASH_COMMAND_HANDLERS: Readonly<
  Record<ParsedSlashCommand['kind'], (state: ChatSessionState, command: ParsedSlashCommand) => Promise<'continue' | 'exit'>>
> = {
  help: async (state) => {
    state.renderer.writeLine(formatReplSlashHelp());
    return 'continue';
  },
  exit: async (state) => {
    if (!state.options.quiet) state.renderer.writeInfo('Goodbye.');
    return 'exit';
  },
  new: async (state) => {
    state.conversationId = null;
    state.turnCount = 0;
    state.lastTurnTrace = null;
    state.renderer.writeInfo('Started a new conversation.');
    return 'continue';
  },
  agent: (state, command) => handleAgentSlashCommand(state, command.kind === 'agent' ? command.target : undefined),
  model: (state, command) => (command.kind === 'model' ? handleModelSlashCommand(state, command) : Promise.resolve('continue')),
  trace: async (state) => {
    if (!state.lastTurnTrace) state.renderer.writeInfo('No completed turn yet.');
    else state.renderer.writeLine(formatTraceSummaryOutput(state.lastTurnTrace));
    return 'continue';
  },
  history: async (state) => handleHistorySlashCommand(state),
  paste: async () => 'continue',
  unknown: async (state, command) => {
    if (command.kind === 'unknown') {
      state.renderer.writeWarning(`Unknown command "${command.command}". Type /help for available commands.`);
    }
    return 'continue';
  },
};

async function ensureChatConversation(state: ChatSessionState, userPrompt: string): Promise<UUID> {
  if (state.conversationId) return state.conversationId;
  const title = userPrompt.replace(/\s+/g, ' ').trim().slice(0, 120) || 'CLI Chat';
  const created = await state.createConversation.execute({
    title,
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    targetId: state.activeAgent.id,
    targetName: state.activeAgent.name,
    projectId: state.project.id as UUID,
  });
  state.conversationId = created.id;
  return created.id;
}

async function handleAcpPromptChunk(
  state: ChatSessionState,
  chunk: Extract<Awaited<ReturnType<ConversationGenerationRunService['subscribe']>> extends AsyncIterable<infer T> ? T : never, { type: 'acp-user-prompt' }>,
  startedRunId: UUID,
  currentRun: ActiveRunControl,
): Promise<void> {
  if (state.promptService.isHeadless || !state.acpCoordinator?.hasPending(startedRunId)) return;
  state.renderer.flush();
  const response = await state.promptService.promptAcpUserPrompt(chunk, currentRun.promptController.signal);
  try {
    state.runService.respondAcpUserPrompt({
      runId: startedRunId,
      requestId: chunk.requestId,
      outcome: response.outcome,
      answers: response.answers,
      reason: response.reason,
    });
  } catch {
    // Ignore if run already settled or cancelled concurrently.
  }
}

async function handleClosedInputChunk(
  state: ChatSessionState,
  chunk: Extract<
    Awaited<ReturnType<ConversationGenerationRunService['subscribe']>> extends AsyncIterable<infer T> ? T : never,
    { type: 'closed-input-request' }
  >,
  started: { runId: UUID; conversationId: UUID },
  currentRun: ActiveRunControl,
): Promise<boolean> {
  if (state.promptService.isHeadless) {
    await state.runService.cancel({ runId: started.runId, conversationId: started.conversationId }).catch(() => undefined);
    currentRun.cancelled = true;
    return true;
  }
  state.renderer.flush();
  const values = await state.promptService.promptClosedInput(chunk, currentRun.promptController.signal);
  if (values === null) {
    await state.runService.cancel({ runId: started.runId, conversationId: started.conversationId }).catch(() => undefined);
    currentRun.cancelled = true;
    return true;
  }
  await state.runService.resumeClosedExecution({ runId: started.runId, expectedVersion: chunk.version, values });
  return false;
}

type StreamChunkItem = Awaited<ReturnType<ConversationGenerationRunService['subscribe']>> extends AsyncIterable<infer T> ? T : never;

function extractStreamChunkError(chunk: StreamChunkItem): string | null {
  if (chunk.type === 'error') return errorToString(chunk.error);
  if (chunk.type === 'generation-interrupted') return chunk.message;
  return null;
}

async function processStreamChunk(
  state: ChatSessionState,
  chunk: StreamChunkItem,
  started: { runId: UUID; conversationId: UUID },
  currentRun: ActiveRunControl,
  answeredPromptIds: Set<string>,
  handledClosedRequestIds: Set<string>,
): Promise<{ stop: boolean; error: string | null }> {
  const error = extractStreamChunkError(chunk);
  if (chunk.type === 'acp-user-prompt' && !answeredPromptIds.has(chunk.requestId)) {
    answeredPromptIds.add(chunk.requestId);
    await handleAcpPromptChunk(state, chunk, started.runId, currentRun);
    return { stop: false, error };
  }
  if (chunk.type === 'closed-input-request' && !handledClosedRequestIds.has(`${chunk.requestId}:${chunk.version}`)) {
    handledClosedRequestIds.add(`${chunk.requestId}:${chunk.version}`);
    const cancelled = await handleClosedInputChunk(state, chunk, started, currentRun);
    return { stop: cancelled, error };
  }
  state.renderer.onChunk(chunk);
  return { stop: false, error };
}

async function streamTurnEvents(state: ChatSessionState, started: { runId: UUID; conversationId: UUID }, currentRun: ActiveRunControl): Promise<string | null> {
  const answeredPromptIds = new Set<string>();
  const handledClosedRequestIds = new Set<string>();
  let turnError: string | null = null;

  try {
    for await (const chunk of state.runService.subscribe(started.runId, currentRun.subController.signal, { fromEventIndex: 0 })) {
      const result = await processStreamChunk(state, chunk, started, currentRun, answeredPromptIds, handledClosedRequestIds);
      if (result.error !== null) turnError = result.error;
      if (result.stop) break;
    }
  } catch (error) {
    if (!currentRun.cancelled) turnError = errorToString(error);
  } finally {
    if (currentRun.graceTimer) clearTimeout(currentRun.graceTimer);
  }

  return turnError;
}

async function querySettledTurnSnapshot(runService: ConversationGenerationRunService, runId: UUID) {
  return Promise.race([
    runService.queryRunById(runId).catch(() => null),
    new Promise<null>((resolveWait) => {
      const timer = setTimeout(() => resolveWait(null), POST_ABORT_GRACE_MS);
      timer.unref?.();
    }),
  ]);
}

async function resolveSettledTurnOutcome(
  runService: ConversationGenerationRunService,
  runId: UUID,
  cancelled: boolean,
  initialError: string | null,
): Promise<{ status: 'completed' | 'cancelled' | 'error'; error: string | null }> {
  const settledSnapshot = await querySettledTurnSnapshot(runService, runId);
  const snapshotStatus = settledSnapshot ? settledSnapshot.status : undefined;
  const snapshotError = settledSnapshot ? settledSnapshot.error : null;

  if (cancelled || snapshotStatus === 'cancelled') {
    return { status: 'cancelled', error: initialError };
  }
  if (snapshotStatus === 'error' || initialError) {
    return { status: 'error', error: initialError || snapshotError || 'Conversation generation failed' };
  }
  return { status: 'completed', error: null };
}

function buildUsageOverrideFromExport(exported: FullExecutionExport | null) {
  if (!exported) return {};
  return {
    usage: {
      inputTokens: exported.summary.inputTokens,
      cachedInputTokens: exported.summary.cachedInputTokens,
      outputTokens: exported.summary.outputTokens,
      reasoningTokens: exported.summary.reasoningTokens,
      totalTokens: exported.summary.totalTokens,
    },
  };
}

async function exportTurnTrace(
  state: ChatSessionState,
  startedRunId: UUID | null,
  activeConversationId: UUID,
): Promise<{ traceId: string | null; exported: FullExecutionExport | null }> {
  const traceId = startedRunId ? await resolveConversationTraceId(state.app, startedRunId, activeConversationId) : null;
  if (!traceId || !state.traceService) return { traceId, exported: null };
  const exported = await state.traceService.exportFullExecution(traceId).catch(() => null);
  return { traceId, exported };
}

async function persistSessionTraceIfEnabled(state: ChatSessionState, activeConversationId: UUID, effectiveModelName: string | null): Promise<void> {
  if (!state.options.traceOut) return;
  await writeSessionTraceFile(
    state.options.traceOut,
    {
      cwd: state.canonicalCwd,
      projectId: state.project.id,
      conversationId: activeConversationId,
      agentId: state.activeAgent.id,
      provider: state.activeProvider ? state.activeProvider.name : null,
      model: effectiveModelName,
      startedAt: state.sessionStartedAt,
    },
    state.sessionTurns,
  ).catch((error) => {
    state.renderer.writeWarning(`Warning: failed to write trace file: ${errorToString(error)}`);
  });
}

async function finalizeAndRecordChatTurn(
  state: ChatSessionState,
  turnMeta: {
    userPrompt: string;
    activeConversationId: UUID;
    startedRunId: UUID | null;
    effectiveModelName: string | null;
    turnStartedAtMs: number;
    turnStartedAt: string;
    turnStatus: 'completed' | 'cancelled' | 'error';
    turnError: string | null;
  },
): Promise<void> {
  const { traceId, exported } = await exportTurnTrace(state, turnMeta.startedRunId, turnMeta.activeConversationId);
  const completedAtMs = Date.now();
  const durationMs = Math.max(0, completedAtMs - turnMeta.turnStartedAtMs);

  const turnSummary = state.renderer.renderTurnFooter({
    model: turnMeta.effectiveModelName,
    durationMs,
    status: turnMeta.turnStatus,
    ...buildUsageOverrideFromExport(exported),
  });

  state.turnCount += 1;
  const traceRecord: ChatTurnTraceRecord = {
    turnNumber: state.turnCount,
    prompt: turnMeta.userPrompt,
    conversationId: turnMeta.activeConversationId,
    runId: turnMeta.startedRunId ?? '',
    traceId,
    agentId: state.activeAgent.id,
    provider: state.activeProvider ? state.activeProvider.name : null,
    model: turnMeta.effectiveModelName,
    status: turnMeta.turnStatus,
    startedAt: turnMeta.turnStartedAt,
    completedAt: new Date(completedAtMs).toISOString(),
    durationMs,
    finalText: turnSummary.text,
    error: turnMeta.turnError,
    summary: turnSummary,
    modelCalls: exported ? exported.modelCalls : [],
    events: exported ? exported.events : [],
  };
  state.lastTurnTrace = traceRecord;
  state.sessionTurns.push(traceRecord);
  await persistSessionTraceIfEnabled(state, turnMeta.activeConversationId, turnMeta.effectiveModelName);
}

function resolveEffectiveTurnModelName(state: ChatSessionState): string | null {
  if (state.activeModel) return state.activeModel.name;
  if (state.activeAgent.model) return state.activeAgent.model.name;
  return state.options.model ?? null;
}

async function executeSingleChatTurn(state: ChatSessionState, userPrompt: string, sigintState: ChatSigintState): Promise<void> {
  const activeConversationId = await ensureChatConversation(state, userPrompt);
  const turnStartedAtMs = Date.now();
  const turnStartedAt = new Date(turnStartedAtMs).toISOString();
  const effectiveModelName = resolveEffectiveTurnModelName(state);
  state.renderer.resetTurn({ model: effectiveModelName, startedAtMs: turnStartedAtMs });

  let startedRunId: UUID | null = null;
  let turnError: string | null = null;
  let turnStatus: 'completed' | 'cancelled' | 'error' = 'completed';

  try {
    const modelOverrideField = state.activeModel ? { modelOverride: state.activeModel } : {};
    const started = await state.runService.start({
      conversationId: activeConversationId,
      agentId: state.activeAgent.id,
      projectId: state.project.id as UUID,
      userPrompt,
      context: { currentPath: state.canonicalCwd },
      ...modelOverrideField,
    });
    startedRunId = started.runId;

    const currentRun: ActiveRunControl = {
      runId: started.runId,
      conversationId: started.conversationId,
      cancelled: false,
      subController: new AbortController(),
      promptController: new AbortController(),
    };
    sigintState.activeRun = currentRun;

    const streamError = await streamTurnEvents(state, started, currentRun);
    const settled = await resolveSettledTurnOutcome(state.runService, started.runId, currentRun.cancelled, streamError);
    turnStatus = settled.status;
    turnError = settled.error;
  } catch (error) {
    turnStatus = 'error';
    turnError = errorToString(error);
    state.renderer.writeError(`Error: ${turnError}`);
  } finally {
    if (sigintState.activeRun?.graceTimer) clearTimeout(sigintState.activeRun.graceTimer);
    sigintState.activeRun = null;
  }

  await finalizeAndRecordChatTurn(state, {
    userPrompt,
    activeConversationId,
    startedRunId,
    effectiveModelName,
    turnStartedAtMs,
    turnStartedAt,
    turnStatus,
    turnError,
  });
}

async function resolveInitialChatAgent(
  app: INestApplicationContext,
  projectId: string,
  options: CliChatOptions,
  resumedConversation: ConversationEntity | null,
): Promise<AgentEntity> {
  const resumedTarget = resumedConversation?.targetId ? String(resumedConversation.targetId) : undefined;
  const requestedAgentRef = options.agent ?? resumedTarget;
  return resolveTargetAgent(app, projectId, requestedAgentRef).catch(async (error) => {
    if (!options.agent && resumedTarget) return resolveTargetAgent(app, projectId);
    throw error;
  });
}

async function countPriorTurns(app: INestApplicationContext, conversationId: UUID | null): Promise<number> {
  if (!conversationId) return 0;
  const messagesRepo = app.get(MessagesRepository, { strict: false });
  if (!messagesRepo) return 0;
  return messagesRepo.countUserMessages(conversationId).catch(() => 0);
}

async function initializeChatSessionState(
  app: INestApplicationContext,
  options: CliChatOptions,
  canonicalCwd: string,
  renderer: TerminalStreamRenderer,
  promptService: CliInteractivePromptService,
): Promise<ChatSessionState> {
  const project = await resolveOrCreateProject(app, canonicalCwd);
  const requireModel = [options.provider, options.baseUrl, options.apiKey, options.apiKeyEnv].some(Boolean);
  const providerResult = await bootstrapCliProviderAndModel(app, options, { env: process.env, requireModel });

  const activeProvider = providerResult ? providerResult.provider : null;
  const activeModel = providerResult ? providerResult.model : null;
  const resumedConversation = await resolveResumedConversation(app, project.id as UUID, options);
  const activeAgent = await resolveInitialChatAgent(app, project.id, options, resumedConversation);

  if (activeModel) {
    await ensureAgentHasModelConfigured(app, activeAgent, activeModel);
  }

  const conversationId: UUID | null = resumedConversation ? resumedConversation.id : null;
  const turnCount = await countPriorTurns(app, conversationId);

  return {
    app,
    options,
    canonicalCwd,
    project,
    renderer,
    promptService,
    createConversation: app.get(CreateConversationUseCase, { strict: false }),
    runService: app.get(ConversationGenerationRunService, { strict: false }),
    acpCoordinator: app.get(AcpUserPromptCoordinator, { strict: false }) ?? null,
    traceService: app.get(ExecutionTraceService, { strict: false }) ?? null,
    queryAgents: app.get(QueryAgentsUseCase, { strict: false }),
    activeProvider,
    activeModel,
    activeAgent,
    conversationId,
    turnCount,
    lastTurnTrace: null,
    sessionTurns: [],
    sessionStartedAt: new Date().toISOString(),
  };
}

async function runChatReplLoop(state: ChatSessionState, sigintState: ChatSigintState): Promise<number> {
  while (true) {
    sigintState.idlePromptController = new AbortController();
    const input = await state.promptService.readTurnInput(sigintState.idlePromptController.signal);
    sigintState.idlePromptController = null;

    if (input.kind === 'eof') return CLI_EXIT_CODES.completed;
    if (input.kind === 'interrupted' || sigintState.idleInterrupted) {
      if (!state.options.quiet) state.renderer.writeInfo('\nInterrupted.');
      return CLI_EXIT_CODES.interrupted;
    }
    if (input.kind === 'slash') {
      const outcome = await SLASH_COMMAND_HANDLERS[input.command.kind](state, input.command);
      if (outcome === 'exit') return CLI_EXIT_CODES.completed;
      continue;
    }
    await executeSingleChatTurn(state, input.text, sigintState);
  }
}

async function teardownChatResources(
  runtime: Awaited<ReturnType<typeof import('../bootstrap.js').bootstrapCliRuntime>> | null,
  envHandle: EnvIsolationHandle,
  promptService: CliInteractivePromptService,
  onSigint: () => void,
): Promise<void> {
  process.removeListener('SIGINT', onSigint);
  promptService.close();
  if (runtime) {
    await runtime.flushHooks().catch(() => undefined);
    await runtime.close().catch(() => undefined);
  } else if (envHandle.ephemeralDir) {
    await rm(envHandle.ephemeralDir, { recursive: true, force: true }).catch(() => undefined);
  }
  envHandle.restoreEnv();
}

interface ResolvedChatIo {
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  isTTY: boolean;
}

function detectStreamsTty(stdin: NodeJS.ReadableStream, stdout: NodeJS.WritableStream): boolean {
  const inStream = stdin as NodeJS.ReadStream;
  const outStream = stdout as NodeJS.WriteStream;
  return Boolean(inStream.isTTY && outStream.isTTY);
}

function resolveChatIo(io?: CliChatIo): ResolvedChatIo {
  const source = io ?? {};
  const stdin = source.stdin ?? process.stdin;
  const stdout = source.stdout ?? process.stdout;
  const stderr = source.stderr ?? process.stderr;
  const isTTY = source.isTTY ?? detectStreamsTty(stdin, stdout);
  return { stdin, stdout, stderr, isTTY };
}

function buildPromptEnv(callerHeadless: string | undefined): NodeJS.ProcessEnv {
  const promptEnv: NodeJS.ProcessEnv = { ...process.env };
  if (callerHeadless === undefined) delete promptEnv.LILKA_HEADLESS;
  else promptEnv.LILKA_HEADLESS = callerHeadless;
  return promptEnv;
}

async function prepareChatInvocation(
  subArgs: string[],
  global: CliGlobalOptions,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream,
): Promise<{ ok: true; options: CliChatOptions; canonicalCwd: string } | { ok: false; exitCode: number }> {
  let options: CliChatOptions;
  try {
    options = parseChatArgs(subArgs, global);
  } catch (error) {
    stderr.write(`Error: ${errorToString(error)}\n`);
    return { ok: false, exitCode: error instanceof CliError ? error.exitCode : CLI_EXIT_CODES.configError };
  }

  if (options.help) {
    stdout.write(formatChatHelp());
    return { ok: false, exitCode: CLI_EXIT_CODES.completed };
  }

  try {
    const canonicalCwd = await realpath(options.cwd);
    return { ok: true, options, canonicalCwd };
  } catch {
    stderr.write(`Error: Workspace directory does not exist: ${options.cwd}\n`);
    return { ok: false, exitCode: CLI_EXIT_CODES.configError };
  }
}

async function executeChatSession(options: CliChatOptions, canonicalCwd: string, resolvedIo: ResolvedChatIo): Promise<number> {
  const { stdin, stdout, stderr, isTTY } = resolvedIo;
  const callerHeadless = process.env.LILKA_HEADLESS;
  const envHandle = await applyChatEnvIsolation(options);
  let runtime: Awaited<ReturnType<typeof import('../bootstrap.js').bootstrapCliRuntime>> | null = null;
  const promptEnv = buildPromptEnv(callerHeadless);
  const promptService = new CliInteractivePromptService({ stdin, stdout, stderr, isTTY, env: promptEnv, promptText: 'lilka> ' });
  const renderer = new TerminalStreamRenderer({ stdout, stderr, isTTY, showReasoning: options.showReasoning, env: process.env });
  const sigintState: ChatSigintState = { activeRun: null, idlePromptController: null, idleInterrupted: false, runServiceRef: null };
  const onSigint = createChatSigintHandler(sigintState);
  process.on('SIGINT', onSigint);

  try {
    const { bootstrapCliRuntime } = await import('../bootstrap.js');
    runtime = await bootstrapCliRuntime({ ephemeralDir: envHandle.ephemeralDir });
    const state = await initializeChatSessionState(runtime.app, options, canonicalCwd, renderer, promptService);
    sigintState.runServiceRef = state.runService;
    writeChatSessionBanner(state, isTTY);
    return await runChatReplLoop(state, sigintState);
  } catch (error) {
    if (!options.quiet) stderr.write(`Error: ${errorToString(error)}\n`);
    return error instanceof CliError ? error.exitCode : CLI_EXIT_CODES.executionError;
  } finally {
    await teardownChatResources(runtime, envHandle, promptService, onSigint);
  }
}

export async function runChatCommand(subArgs: string[], global: CliGlobalOptions, io?: CliChatIo): Promise<number> {
  const resolvedIo = resolveChatIo(io);
  const prepared = await prepareChatInvocation(subArgs, global, resolvedIo.stdout, resolvedIo.stderr);
  if (!prepared.ok) return prepared.exitCode;
  return executeChatSession(prepared.options, prepared.canonicalCwd, resolvedIo);
}
