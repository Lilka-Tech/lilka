import type { z } from 'zod';

export interface DotAgentsModelMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface DotAgentsGenerateTextRequest {
  readonly system?: string;
  readonly prompt?: string;
  readonly messages?: readonly DotAgentsModelMessage[];
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly signal?: AbortSignal;
}

export interface DotAgentsTokenUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
}

export interface DotAgentsGenerateTextResult {
  readonly text: string;
  readonly finishReason?: string;
  readonly usage?: DotAgentsTokenUsage;
}

export interface DotAgentsGenerateObjectRequest<TSchema extends z.ZodType> extends DotAgentsGenerateTextRequest {
  readonly schema: TSchema;
  readonly schemaName?: string;
  readonly schemaDescription?: string;
}

export interface DotAgentsGenerateObjectResult<TOutput> {
  readonly object: TOutput;
  readonly finishReason?: string;
  readonly usage?: DotAgentsTokenUsage;
}

/**
 * Runtime-agnostic language model surface exposed on `ctx.model` (required) and
 * `ctx.supportModel` (optional, fast/lightweight helper model).
 */
export interface DotAgentsModelClient {
  readonly id: string;
  readonly provider: string;
  generateText(request: DotAgentsGenerateTextRequest): Promise<DotAgentsGenerateTextResult>;
  generateObject<TSchema extends z.ZodType>(request: DotAgentsGenerateObjectRequest<TSchema>): Promise<DotAgentsGenerateObjectResult<z.infer<TSchema>>>;
  streamText?(request: DotAgentsGenerateTextRequest): AsyncIterable<string>;
}

export interface DotAgentsDecisionOption {
  readonly id: string;
  readonly description: string;
}

export interface DotAgentsScoreLevel {
  readonly id: string;
  readonly label: string;
  readonly value: number;
}

export interface DotAgentsPredicateDecisionInput {
  readonly prompt: string;
  readonly state: string;
  readonly trueDescription?: string;
  readonly falseDescription?: string;
  readonly signal?: AbortSignal;
}

export interface DotAgentsPredicateDecisionResult {
  readonly value: boolean;
  readonly probability: number;
  readonly confidence?: number;
}

export interface DotAgentsChoiceDecisionInput<TOptions extends readonly DotAgentsDecisionOption[]> {
  readonly prompt: string;
  readonly state: string;
  readonly options: TOptions;
  readonly signal?: AbortSignal;
}

export interface DotAgentsChoiceDecisionResult<TId extends string> {
  readonly selectedId: TId | null;
  readonly abstained: boolean;
  readonly confidence?: number;
  readonly probabilities?: Partial<Record<TId, number>>;
}

export interface DotAgentsScoreDecisionInput {
  readonly prompt: string;
  readonly state: string;
  readonly legend: readonly DotAgentsScoreLevel[];
  readonly signal?: AbortSignal;
}

export interface DotAgentsScoreDecisionResult {
  readonly expected: number;
  readonly confidence?: number;
  readonly probabilities: Record<string, number>;
}

/**
 * Optional typed Decisions API (System 1 / OpenAI Decisions / TypeSafe).
 * Present on `ctx.decisions` only when enabled and configured for the active project.
 */
export interface DotAgentsDecisionsClient {
  predicate(input: DotAgentsPredicateDecisionInput): Promise<DotAgentsPredicateDecisionResult>;
  choice<const TOptions extends readonly DotAgentsDecisionOption[]>(
    input: DotAgentsChoiceDecisionInput<TOptions>,
  ): Promise<DotAgentsChoiceDecisionResult<TOptions[number]['id']>>;
  score(input: DotAgentsScoreDecisionInput): Promise<DotAgentsScoreDecisionResult>;
}

export interface DotAgentsEmbedResult {
  readonly vectors: number[][];
  readonly model: string;
  readonly dimension: number;
}

/**
 * Optional vector embeddings client configured in Console › Models and
 * selectable per hook pack or individual hook.
 */
export interface DotAgentsEmbeddingsClient {
  readonly backend: 'ollama' | 'openai-compatible';
  readonly model: string;
  embed(input: string | readonly string[], options?: { readonly signal?: AbortSignal }): Promise<DotAgentsEmbedResult>;
}

/**
 * Agnostic actor identity shared identically by primary agents and subagents.
 */
export interface DotAgentsActor {
  readonly kind: 'agent' | 'subagent';
  readonly id: string;
  readonly name: string;
  readonly depth: number;
  readonly parentRunId?: string;
  readonly role?: string;
}

export interface DotAgentsWorkspace {
  readonly projectId: string | null;
  readonly projectRoot: string | null;
  readonly agentsRoot: string;
  readonly globalAgentsRoot: string;
  readonly cwd: string | null;
}

export interface DotAgentsSession {
  readonly runId: string | null;
  readonly conversationId: string | null;
  readonly taskId: string | null;
  readonly principal: string | null;
  readonly toolCallId?: string;
}

export interface DotAgentsLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/**
 * Unified, runtime-agnostic execution context provided identically to tools and
 * hooks regardless of whether they are invoked by a primary agent or a subagent.
 */
export interface DotAgentsContext<THost extends Record<string, unknown> = Record<string, unknown>> {
  /** Required: active language model bound to the executing agent or subagent. */
  readonly model: DotAgentsModelClient;
  /** Optional: faster/cheaper helper model (e.g. Haiku / tiers.system1). */
  readonly supportModel?: DotAgentsModelClient;
  /** Optional: typed Decisions API when enabled in Console or on the active project. */
  readonly decisions?: DotAgentsDecisionsClient;
  /** Optional: embeddings client configured in Console › Models (or overridden by the hook). */
  readonly embeddings?: DotAgentsEmbeddingsClient;
  /** Identical actor identity for both agents and subagents. */
  readonly actor: DotAgentsActor;
  /** Active workspace paths and `.agents` roots. */
  readonly workspace: DotAgentsWorkspace;
  /** Current run/conversation/task correlation identifiers. */
  readonly session: DotAgentsSession;
  /** Cancellation signal for the current tool call or hook invocation. */
  readonly signal?: AbortSignal;
  /** Structured logger routed to runtime diagnostics. */
  readonly log: DotAgentsLogger;
  /** Host capability namespaces explicitly declared by the tool or hook. */
  readonly host: THost;
}
