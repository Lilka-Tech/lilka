import type { z } from 'zod';

export type DotAgentsContentPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly path?: string; readonly dataUrl?: string; readonly base64?: string; readonly mimeType?: string }
  | { readonly type: 'audio'; readonly path?: string; readonly dataUrl?: string; readonly base64?: string; readonly mimeType?: string }
  | { readonly type: 'video'; readonly path?: string; readonly dataUrl?: string; readonly base64?: string; readonly mimeType?: string }
  | {
      readonly type: 'file';
      readonly path?: string;
      readonly dataUrl?: string;
      readonly base64?: string;
      readonly mimeType: string;
      readonly fileName?: string;
    };

export interface DotAgentsModelMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string | readonly DotAgentsContentPart[];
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
 * Runtime-agnostic language model surface exposed on `ctx.model` (required),
 * `ctx.supportModel` (optional helper), and multimodal input models
 * (`ctx.vision`, `ctx.audioInput`, `ctx.videoInput`).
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

export type DotAgentsBatchQuestion =
  | {
      readonly kind: 'choice';
      readonly id: string;
      readonly prompt: string;
      readonly options: readonly DotAgentsDecisionOption[];
    }
  | {
      readonly kind: 'predicate';
      readonly id: string;
      readonly prompt: string;
      readonly trueDescription?: string;
      readonly falseDescription?: string;
    }
  | {
      readonly kind: 'score';
      readonly id: string;
      readonly prompt: string;
      readonly legend: readonly DotAgentsScoreLevel[];
    };

export type DotAgentsBatchAnswer =
  | ({ readonly kind: 'choice' } & DotAgentsChoiceDecisionResult<string>)
  | ({ readonly kind: 'predicate' } & DotAgentsPredicateDecisionResult)
  | ({ readonly kind: 'score' } & DotAgentsScoreDecisionResult)
  | { readonly kind: 'abstain' };

export interface DotAgentsBatchDecisionInput {
  readonly state: string | Record<string, unknown>;
  readonly questions: readonly DotAgentsBatchQuestion[];
  readonly signal?: AbortSignal;
}

/**
 * Optional typed Decisions API (System 1 / OpenAI Decisions / TypeSafe).
 */
export interface DotAgentsDecisionsClient {
  predicate(input: DotAgentsPredicateDecisionInput): Promise<DotAgentsPredicateDecisionResult>;
  choice<const TOptions extends readonly DotAgentsDecisionOption[]>(
    input: DotAgentsChoiceDecisionInput<TOptions>,
  ): Promise<DotAgentsChoiceDecisionResult<TOptions[number]['id']>>;
  score(input: DotAgentsScoreDecisionInput): Promise<DotAgentsScoreDecisionResult>;
  askMany?(input: DotAgentsBatchDecisionInput): Promise<Record<string, DotAgentsBatchAnswer>>;
}

export interface DotAgentsEmbedResult {
  readonly vectors: number[][];
  readonly model: string;
  readonly dimension: number;
}

/**
 * Optional vector embeddings client configured in Console › Models and
 * selectable per tool/hook pack or individual tool/hook.
 */
export interface DotAgentsEmbeddingsClient {
  readonly backend: 'ollama' | 'openai-compatible' | 'local-onnx';
  readonly model: string;
  embed(input: string | readonly string[], options?: { readonly signal?: AbortSignal; readonly mode?: 'query' | 'passage' }): Promise<DotAgentsEmbedResult>;
}

export interface DotAgentsGeneratedMediaAsset {
  readonly path: string;
  readonly relativePath: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly width?: number;
  readonly height?: number;
  readonly durationSeconds?: number;
}

export interface DotAgentsGenerateImageRequest {
  readonly prompt: string;
  readonly n?: number;
  readonly size?: `${number}x${number}`;
  readonly aspectRatio?: `${number}:${number}`;
  readonly seed?: number;
  readonly referenceImagePaths?: readonly string[];
  readonly maskPath?: string;
  readonly outputPath?: string;
  readonly signal?: AbortSignal;
}

export interface DotAgentsGenerateImageResult {
  readonly images: readonly DotAgentsGeneratedMediaAsset[];
  readonly revisedPrompt?: string;
  readonly model: string;
  readonly provider: string;
}

export interface DotAgentsImageClient {
  readonly id: string;
  readonly provider: string;
  generate(request: DotAgentsGenerateImageRequest): Promise<DotAgentsGenerateImageResult>;
}

export interface DotAgentsGenerateSpeechRequest {
  readonly text: string;
  readonly voice?: string;
  readonly format?: 'mp3' | 'wav' | 'opus' | 'aac' | 'flac';
  readonly speed?: number;
  readonly instructions?: string;
  readonly language?: string;
  readonly outputPath?: string;
  readonly signal?: AbortSignal;
}

export interface DotAgentsGenerateSpeechResult {
  readonly audio: DotAgentsGeneratedMediaAsset;
  readonly format: string;
  readonly model: string;
  readonly provider: string;
}

export interface DotAgentsGenerateAudioRequest {
  readonly prompt: string;
  readonly kind?: 'music' | 'sfx' | 'ambient' | 'auto';
  readonly durationSeconds?: number;
  readonly format?: 'mp3' | 'wav' | 'flac' | 'ogg';
  readonly seed?: number;
  readonly outputPath?: string;
  readonly signal?: AbortSignal;
}

export interface DotAgentsGenerateAudioResult {
  readonly audio: DotAgentsGeneratedMediaAsset;
  readonly format: string;
  readonly model: string;
  readonly provider: string;
}

export interface DotAgentsAudioClient {
  readonly id: string;
  readonly provider: string;
  generateSpeech(request: DotAgentsGenerateSpeechRequest): Promise<DotAgentsGenerateSpeechResult>;
  generateAudio(request: DotAgentsGenerateAudioRequest): Promise<DotAgentsGenerateAudioResult>;
}

export interface DotAgentsGenerateVideoRequest {
  readonly prompt: string;
  readonly referenceImagePath?: string;
  readonly aspectRatio?: `${number}:${number}`;
  readonly resolution?: `${number}x${number}`;
  readonly durationSeconds?: number;
  readonly fps?: number;
  readonly seed?: number;
  readonly n?: number;
  readonly outputPath?: string;
  readonly signal?: AbortSignal;
}

export interface DotAgentsGenerateVideoResult {
  readonly videos: readonly DotAgentsGeneratedMediaAsset[];
  readonly model: string;
  readonly provider: string;
}

export interface DotAgentsVideoClient {
  readonly id: string;
  readonly provider: string;
  generate(request: DotAgentsGenerateVideoRequest): Promise<DotAgentsGenerateVideoResult>;
}

export interface DotAgentsTranscribeRequest {
  readonly path: string;
  readonly language?: string;
  readonly prompt?: string;
  readonly signal?: AbortSignal;
}

export interface DotAgentsTranscriptionSegment {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface DotAgentsTranscribeResult {
  readonly sourcePath: string;
  readonly transcript: string;
  readonly language: string | null;
  readonly durationSeconds: number | null;
  readonly segments: readonly DotAgentsTranscriptionSegment[];
  readonly model: string;
  readonly provider: string;
}

export interface DotAgentsTranscriptionClient {
  readonly id: string;
  readonly provider: string;
  transcribe(request: DotAgentsTranscribeRequest): Promise<DotAgentsTranscribeResult>;
}

/**
 * Shared model override map accepted by `defineTool`, `defineToolPack`,
 * `defineHook`, and `defineHookPack`. Each slot accepts a Console model id,
 * `provider/model` reference, `'default'`, `'inherit'`, or `'disabled'`.
 */
export interface DotAgentsModelsConfig {
  readonly model?: string | null;
  readonly support?: string | null;
  readonly decisions?: string | null;
  readonly embeddings?: string | null;
  readonly transcription?: string | null;
  readonly image?: string | null;
  readonly vision?: string | null;
  readonly audio?: string | null;
  readonly audioInput?: string | null;
  readonly video?: string | null;
  readonly videoInput?: string | null;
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

export interface DotAgentsSubproject {
  readonly name: string;
  readonly path: string;
  readonly root: string;
}

export interface DotAgentsWorkspace {
  readonly projectId: string | null;
  readonly projectRoot: string | null;
  readonly agentsRoot: string;
  readonly globalAgentsRoot: string;
  readonly cwd: string | null;
  readonly subprojects?: readonly DotAgentsSubproject[];
}

export interface DotAgentsSession {
  readonly runId: string | null;
  readonly conversationId: string | null;
  readonly taskId: string | null;
  readonly principal: string | null;
  readonly userName?: string | null;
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
  /** Optional: faster/cheaper helper model (e.g. Haiku / fast generative). */
  readonly supportModel?: DotAgentsModelClient;
  /** Optional: typed Decisions API when configured in Console, project, pack, or tool/hook. */
  readonly decisions?: DotAgentsDecisionsClient;
  /** Optional: embeddings client configured in Console › Models (or overridden per tool/hook). */
  readonly embeddings?: DotAgentsEmbeddingsClient;
  /** Optional: speech-to-text transcription client. */
  readonly transcription?: DotAgentsTranscriptionClient;
  /** Optional: image generation & editing client. */
  readonly image?: DotAgentsImageClient;
  /** Optional: multimodal vision (image-input) language model client. */
  readonly vision?: DotAgentsModelClient;
  /** Optional: speech/audio generation (TTS) client. */
  readonly audio?: DotAgentsAudioClient;
  /** Optional: native audio-input multimodal language model client. */
  readonly audioInput?: DotAgentsModelClient;
  /** Optional: video generation client. */
  readonly video?: DotAgentsVideoClient;
  /** Optional: native video-input multimodal language model client. */
  readonly videoInput?: DotAgentsModelClient;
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
