import type { INestApplicationContext } from '@nestjs/common';
import type { TaskExecutionEvent } from '@/server/lilka/tasks/domain/dtos/task-execution.dto';
import type { ConversationGenerationTransportChunk } from '@/server/shared/types/message-generation.type';

export const CLI_EXIT_CODES = {
  completed: 0,
  executionError: 1,
  configError: 2,
  timeout: 124,
  interrupted: 130,
} as const;

export type CliExitCode = (typeof CLI_EXIT_CODES)[keyof typeof CLI_EXIT_CODES];

export class CliError extends Error {
  readonly exitCode: CliExitCode;
  readonly code: string;

  constructor(message: string, exitCode: CliExitCode, code = 'CLI_ERROR') {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
    this.code = code;
  }
}

export class CliConfigError extends CliError {
  constructor(message: string, code = 'CLI_CONFIG_ERROR') {
    super(message, CLI_EXIT_CODES.configError, code);
    this.name = 'CliConfigError';
  }
}

export type CliOutputMode = 'text' | 'json' | 'ndjson';

export interface CliGlobalOptions {
  dataDir?: string;
  agentsHome?: string;
  ephemeral: boolean;
  noHooks: boolean;
  unrestrictedFs: boolean;
  quiet: boolean;
  output: CliOutputMode;
  help: boolean;
  version: boolean;
}

export interface CliProviderOptions {
  provider?: string;
  model?: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  apiKey?: string;
}

export interface CliRunOptions extends CliGlobalOptions, CliProviderOptions {
  cwd: string;
  agent?: string;
  line?: string;
  prompt?: string;
  promptFile?: string;
  skillsDir?: string;
  traceOut?: string;
  timeoutMs?: number;
  positionals: string[];
}

export interface CliBootstrapOptions extends CliGlobalOptions, CliProviderOptions {
  cwd?: string;
}

export type ParsedCliCommand =
  | { command: 'help'; topic?: string; global: CliGlobalOptions }
  | { command: 'version'; global: CliGlobalOptions }
  | { command: 'run'; options: CliRunOptions; global: CliGlobalOptions }
  | { command: 'bootstrap'; options: CliBootstrapOptions; global: CliGlobalOptions };

export interface CliIo {
  stdoutWrite: (chunk: string) => void;
  stderrWrite: (chunk: string) => void;
  stdin?: NodeJS.ReadableStream;
  env?: NodeJS.ProcessEnv;
}

export interface CliRuntimeHandle {
  readonly app: INestApplicationContext;
  readonly ephemeralDir: string | null;
  readonly dataDir: string;
  readonly databasePath: string;
  readonly agentsHome: string;
  flushHooks(): Promise<void>;
  close(): Promise<void>;
}

export interface CliCommandContext {
  readonly runtime: CliRuntimeHandle;
  readonly io: CliIo;
  readonly signal: AbortSignal;
}

export type CliCommandHandler = (argv: string[], context: CliCommandContext) => Promise<number>;

export type DotAgentsSelfAuthoringKind = 'tool' | 'hook' | 'skill' | 'agent' | 'line';

export interface DotAgentsSelfAuthoringItem {
  kind: DotAgentsSelfAuthoringKind;
  path: string;
}

export interface DotAgentsSelfAuthoringSummary {
  created: DotAgentsSelfAuthoringItem[];
  modified: DotAgentsSelfAuthoringItem[];
  invokedCreatedTools: string[];
  triggeredCreatedHooks: string[];
}

export type CliToolErrorCategory = 'not_found' | 'validation' | 'permission' | 'execution' | 'timeout' | 'other';

export interface CliTraceDiagnostics {
  bootAndTeardownMs: number;
  toolExecMs: number;
  llmWaitMs: number;
  retryCount: number;
  reworkCount: number;
  commandExitNonZeroCount: number;
  harnessErrorCount: number;
  toolErrorsByCategory: Partial<Record<CliToolErrorCategory, number>>;
}

export interface CliTraceSummary {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  firstTurnInputTokens: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  hookMutationCount: number;
  durationMs: number;
  diagnostics?: CliTraceDiagnostics;
}

export interface CliChildTraceSummary {
  traceId: string;
  taskId: string | null;
  agencyId: string | null;
  status: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  reworkCount: number;
  durationMs: number;
}

export type CliRunStatus = 'completed' | 'failed' | 'timeout' | 'cancelled';

export interface CliCanonicalTraceReport {
  schemaVersion: 1;
  kind: 'chat' | 'line';
  status: CliRunStatus;
  exitCode: number;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  provider: string | null;
  model: string | null;
  cwd: string;
  projectId: string;
  agentId: string | null;
  conversationId: string | null;
  taskId: string | null;
  traceId: string | null;
  finalText: string;
  error: string | null;
  summary: CliTraceSummary;
  selfAuthoring: DotAgentsSelfAuthoringSummary;
  execution: unknown;
  modelCalls: unknown[];
  events: unknown[];
  childTraces?: CliChildTraceSummary[];
}

export interface CliRunFormatter {
  onStart(meta: {
    kind: 'chat' | 'line';
    projectId: string;
    agentId: string | null;
    conversationId: string | null;
    taskId: string | null;
    startedAt: string;
  }): void;
  onChatChunk(chunk: ConversationGenerationTransportChunk): void;
  onTaskEvent(event: TaskExecutionEvent): void;
  onComplete(report: CliCanonicalTraceReport, traceOut?: string | null): void;
}
