import { randomUUID } from 'node:crypto';
import { handleAnthropicCountTokens, handleAnthropicMessages } from './gemini-bridge-anthropic';
import { handleOpenAIChatCompletions, handleOpenAIResponses } from './gemini-bridge-openai';

export interface GeminiFunctionCall {
  name: string;
  args?: Record<string, unknown>;
}

export interface GeminiFunctionResponse {
  name: string;
  response: Record<string, unknown>;
}

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: GeminiFunctionCall;
  functionResponse?: GeminiFunctionResponse;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface GeminiFunctionDeclaration {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface GeminiToolConfig {
  functionCallingConfig: {
    mode: 'AUTO' | 'ANY' | 'NONE';
    allowedFunctionNames?: string[];
  };
}

export interface GeminiGenerationConfig {
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  stopSequences?: string[];
}

export interface GeminiGenerateRequest {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: GeminiContent[];
  tools?: Array<{ functionDeclarations: GeminiFunctionDeclaration[] }>;
  toolConfig?: GeminiToolConfig;
  generationConfig?: GeminiGenerationConfig;
}

export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  cachedContentTokenCount?: number;
  thoughtsTokenCount?: number;
}

export interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: { role?: string; parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: GeminiUsageMetadata;
  modelVersion?: string;
  error?: { code?: number; message?: string; status?: string };
}

export interface ExtractedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface ExtractedGeminiUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
}

export interface GeminiInvocationSuccess {
  ok: true;
  model: string;
  text: string;
  toolCalls: ExtractedToolCall[];
  finishReason: string;
  usage: ExtractedGeminiUsage;
}

export interface GeminiInvocationFailure {
  ok: false;
  status: number;
  errorMessage: string;
}

export type GeminiInvocationResult = GeminiInvocationSuccess | GeminiInvocationFailure;

export interface BridgeStats {
  requestCount: number;
  errorCount: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  firstTurnInputTokens: number;
  totalLlmMs: number;
  firstRequestAtMs: number | null;
  toolCallCount: number;
  errors: string[];
}

export interface GeminiBridgeOptions {
  apiKey: string;
  forceModel?: string;
  defaultModel?: string;
  host?: string;
  port?: number;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface GeminiBridgeContext {
  resolveModel: (requestedModel?: string) => string;
  invokeGemini: (requestedModel: string | undefined, payload: GeminiGenerateRequest, idPrefix: string) => Promise<GeminiInvocationResult>;
  rememberCallName: (callId: string, name: string) => void;
  getCallName: (callId: string) => string | undefined;
  rememberThoughtSignature: (callId: string, signature: string) => void;
  getThoughtSignature: (callId: string) => string | undefined;
}

export interface GeminiProtocolBridge {
  url: string;
  port: number;
  close: () => void;
  resetStats: () => void;
  getStats: () => BridgeStats;
}

const DEFAULT_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-3-flash-preview';
const VALID_SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object']);
const ALLOWED_FORMATS = new Set(['date-time', 'enum']);

export function asObjectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function sanitizeSecretText(text: string): string {
  return text.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

export function createShortId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function parseJsonArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed = JSON.parse(raw);
    return asObjectRecord(parsed);
  } catch {
    return { raw };
  }
}

export function stringifyToolOutput(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item;
        const rec = asObjectRecord(item);
        return typeof rec.text === 'string' ? rec.text : JSON.stringify(item);
      })
      .join('\n');
  }
  if (value === null || value === undefined) return '';
  return JSON.stringify(value);
}

export function buildSseResponse(chunks: readonly string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    },
  });
}

function pickFirstNonNullVariant(variants: readonly unknown[]): { chosen: Record<string, unknown>; nullable: boolean } {
  let nullable = false;
  let chosen: Record<string, unknown> | null = null;
  for (const item of variants) {
    const rec = asObjectRecord(item);
    if (rec.type === 'null') {
      nullable = true;
    } else if (!chosen) {
      chosen = rec;
    }
  }
  return { chosen: chosen ?? {}, nullable };
}

function unwrapUnionVariants(raw: Record<string, unknown>): { schema: Record<string, unknown>; nullable: boolean } {
  const variants = Array.isArray(raw.anyOf) ? raw.anyOf : Array.isArray(raw.oneOf) ? raw.oneOf : null;
  if (!variants || variants.length === 0) {
    return { schema: raw, nullable: false };
  }
  const { chosen, nullable } = pickFirstNonNullVariant(variants);
  const merged: Record<string, unknown> = { ...chosen };
  if (typeof raw.description === 'string' && typeof merged.description !== 'string') {
    merged.description = raw.description;
  }
  return { schema: merged, nullable };
}

function resolveArraySchemaType(rawType: readonly unknown[]): { type: string; nullable: boolean } {
  const nullable = rawType.includes('null');
  const first = rawType.find((item): item is string => typeof item === 'string' && VALID_SCHEMA_TYPES.has(item));
  return { type: first ?? 'string', nullable };
}

function resolveSchemaType(rawType: unknown, raw: Record<string, unknown>): { type: string; nullable: boolean } {
  if (Array.isArray(rawType)) return resolveArraySchemaType(rawType);
  if (typeof rawType === 'string' && VALID_SCHEMA_TYPES.has(rawType)) return { type: rawType, nullable: false };
  if (raw.properties && typeof raw.properties === 'object') return { type: 'object', nullable: false };
  if (raw.items && typeof raw.items === 'object') return { type: 'array', nullable: false };
  return { type: 'string', nullable: false };
}

function sanitizeObjectProperties(rawProps: unknown): Record<string, Record<string, unknown>> {
  const propsRecord = asObjectRecord(rawProps);
  const sanitized: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(propsRecord)) {
    sanitized[key] = sanitizeGeminiSchema(value);
  }
  return sanitized;
}

const NUMERIC_SCHEMA_KEYS = ['minimum', 'maximum', 'minItems', 'maxItems'] as const;

function applyNumericConstraints(target: Record<string, unknown>, src: Record<string, unknown>): void {
  for (const key of NUMERIC_SCHEMA_KEYS) {
    if (typeof src[key] === 'number') target[key] = src[key];
  }
}

function applySchemaConstraints(target: Record<string, unknown>, src: Record<string, unknown>, schemaType: string): void {
  if (typeof src.description === 'string' && src.description.length > 0) target.description = src.description;
  if (typeof src.format === 'string' && ALLOWED_FORMATS.has(src.format)) target.format = src.format;
  if (schemaType === 'string' && Array.isArray(src.enum) && src.enum.length > 0) {
    target.enum = src.enum.map((item) => String(item));
  }
  applyNumericConstraints(target, src);
}

function applyObjectFields(target: Record<string, unknown>, src: Record<string, unknown>): void {
  const props = sanitizeObjectProperties(src.properties);
  target.properties = props;
  if (!Array.isArray(src.required)) return;
  const validRequired = src.required.filter((item): item is string => typeof item === 'string' && item in props);
  if (validRequired.length > 0) target.required = validRequired;
}

export function sanitizeGeminiSchema(schema: unknown): Record<string, unknown> {
  const raw = asObjectRecord(schema);
  const { schema: unwrapped, nullable: unionNullable } = unwrapUnionVariants(raw);
  const { type, nullable: typeNullable } = resolveSchemaType(unwrapped.type, unwrapped);

  const result: Record<string, unknown> = { type };
  if (unionNullable || typeNullable || unwrapped.nullable === true) {
    result.nullable = true;
  }
  applySchemaConstraints(result, unwrapped, type);

  if (type === 'object') {
    applyObjectFields(result, unwrapped);
  } else if (type === 'array') {
    result.items = unwrapped.items ? sanitizeGeminiSchema(unwrapped.items) : { type: 'string' };
  }
  return result;
}

export function sanitizeToolParameters(schema: unknown): Record<string, unknown> | undefined {
  const sanitized = sanitizeGeminiSchema(schema);
  if (sanitized.type !== 'object') return sanitized;
  const props = asObjectRecord(sanitized.properties);
  if (Object.keys(props).length === 0) return undefined;
  return sanitized;
}

export function normalizeGeminiContents(contents: readonly GeminiContent[]): GeminiContent[] {
  const merged: GeminiContent[] = [];
  for (const item of contents) {
    if (!item.parts || item.parts.length === 0) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.role === item.role) {
      prev.parts.push(...item.parts);
    } else {
      merged.push({ role: item.role, parts: [...item.parts] });
    }
  }
  if (merged.length === 0) {
    return [{ role: 'user', parts: [{ text: 'Hello.' }] }];
  }
  if (merged[0].role !== 'user') {
    merged.unshift({ role: 'user', parts: [{ text: 'Continue.' }] });
  }
  return merged;
}

function createEmptyStats(): BridgeStats {
  return {
    requestCount: 0,
    errorCount: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    firstTurnInputTokens: 0,
    totalLlmMs: 0,
    firstRequestAtMs: null,
    toolCallCount: 0,
    errors: [],
  };
}

function extractGeminiUsage(metadata?: GeminiUsageMetadata): ExtractedGeminiUsage {
  const meta = metadata ?? {};
  const inputTokens = Math.max(0, meta.promptTokenCount ?? 0);
  const cachedInputTokens = Math.max(0, meta.cachedContentTokenCount ?? 0);
  const candidatesTokens = Math.max(0, meta.candidatesTokenCount ?? 0);
  const reasoningTokens = Math.max(0, meta.thoughtsTokenCount ?? 0);
  return {
    inputTokens,
    cachedInputTokens,
    outputTokens: candidatesTokens + reasoningTokens,
    reasoningTokens,
  };
}

interface PartExtractionState {
  textSegments: string[];
  toolCalls: ExtractedToolCall[];
  carriedSignature?: string;
}

function recordFunctionCallPart(
  part: GeminiPart,
  state: PartExtractionState,
  idPrefix: string,
  rememberCall: (id: string, name: string, signature?: string) => void,
): void {
  const fn = part.functionCall;
  if (!fn?.name) return;
  const id = createShortId(idPrefix);
  const signature = part.thoughtSignature ?? state.carriedSignature;
  state.carriedSignature = undefined;
  rememberCall(id, fn.name, signature);
  state.toolCalls.push({ id, name: fn.name, args: asObjectRecord(fn.args), thoughtSignature: signature });
}

function consumeGeminiPart(
  part: GeminiPart,
  state: PartExtractionState,
  idPrefix: string,
  rememberCall: (id: string, name: string, signature?: string) => void,
): void {
  if (part.thought) {
    if (part.thoughtSignature) state.carriedSignature = part.thoughtSignature;
    return;
  }
  if (typeof part.text === 'string' && part.text.length > 0) {
    state.textSegments.push(part.text);
    if (part.thoughtSignature) state.carriedSignature = part.thoughtSignature;
  }
  recordFunctionCallPart(part, state, idPrefix, rememberCall);
}

function extractResponseParts(
  parts: readonly GeminiPart[],
  idPrefix: string,
  rememberCall: (id: string, name: string, signature?: string) => void,
): { text: string; toolCalls: ExtractedToolCall[] } {
  const state: PartExtractionState = { textSegments: [], toolCalls: [] };
  for (const part of parts) {
    consumeGeminiPart(part, state, idPrefix, rememberCall);
  }
  return { text: state.textSegments.join(''), toolCalls: state.toolCalls };
}

function updateStatsFromSuccess(stats: BridgeStats, usage: ExtractedGeminiUsage, toolCallCount: number): void {
  stats.inputTokens += usage.inputTokens;
  stats.cachedInputTokens += usage.cachedInputTokens;
  stats.outputTokens += usage.outputTokens;
  stats.reasoningTokens += usage.reasoningTokens;
  if (stats.firstTurnInputTokens === 0 && usage.inputTokens > 0) {
    stats.firstTurnInputTokens = usage.inputTokens;
  }
  stats.toolCallCount += toolCallCount;
}

function recordBridgeError(stats: BridgeStats, status: number, rawMessage: string): GeminiInvocationFailure {
  const errorMessage = sanitizeSecretText(rawMessage);
  stats.errorCount += 1;
  stats.errors.push(errorMessage);
  return { ok: false, status, errorMessage };
}

const RETRYABLE_UPSTREAM_STATUSES = new Set([429, 502, 503, 504]);

type UpstreamGeminiAttempt = { ok: true; body: GeminiGenerateResponse } | { ok: false; status: number; message: string; retryable: boolean };

function parseUpstreamGeminiResponse(response: Response, text: string): UpstreamGeminiAttempt {
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: `Gemini HTTP ${response.status}: ${text.slice(0, 600)}`,
      retryable: RETRYABLE_UPSTREAM_STATUSES.has(response.status),
    };
  }
  const parsed = JSON.parse(text) as GeminiGenerateResponse;
  if (parsed.error?.message) {
    return { ok: false, status: parsed.error.code ?? 500, message: parsed.error.message, retryable: false };
  }
  return { ok: true, body: parsed };
}

async function callUpstreamGeminiOnce(fetchImpl: typeof fetch, endpoint: string, payload: GeminiGenerateRequest): Promise<UpstreamGeminiAttempt> {
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseUpstreamGeminiResponse(response, await response.text());
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, status: 502, message: `Gemini fetch failed: ${msg}`, retryable: true };
  }
}

async function callUpstreamGemini(
  fetchImpl: typeof fetch,
  apiBaseUrl: string,
  apiKey: string,
  model: string,
  payload: GeminiGenerateRequest,
): Promise<{ ok: true; body: GeminiGenerateResponse } | { ok: false; status: number; message: string }> {
  const endpoint = `${apiBaseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const first = await callUpstreamGeminiOnce(fetchImpl, endpoint, payload);
  if (first.ok || !first.retryable) return first;
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 400));
  return callUpstreamGeminiOnce(fetchImpl, endpoint, payload);
}

function handleModelsEndpoint(model: string): Response {
  return Response.json({
    object: 'list',
    data: [{ id: model, object: 'model', created: 0, owned_by: 'google' }],
  });
}

type PostRouteHandler = (req: Request, ctx: GeminiBridgeContext) => Promise<Response>;

const POST_ROUTE_TABLE: Readonly<Record<string, PostRouteHandler>> = {
  '/v1/messages': handleAnthropicMessages,
  '/v1/messages/count_tokens': (req) => handleAnthropicCountTokens(req),
  '/v1/responses': handleOpenAIResponses,
  '/responses': handleOpenAIResponses,
  '/v1/chat/completions': handleOpenAIChatCompletions,
  '/chat/completions': handleOpenAIChatCompletions,
};

function handleGetRoute(pathname: string, ctx: GeminiBridgeContext): Response {
  if (pathname === '/health') return Response.json({ ok: true, model: ctx.resolveModel() });
  if (pathname === '/v1/models' || pathname === '/models') return handleModelsEndpoint(ctx.resolveModel());
  return Response.json({ error: { message: `Unknown route: ${pathname}`, type: 'not_found_error' } }, { status: 404 });
}

async function routeBridgeRequest(req: Request, ctx: GeminiBridgeContext): Promise<Response> {
  const pathname = new URL(req.url).pathname;
  if (req.method === 'GET') return handleGetRoute(pathname, ctx);
  if (req.method !== 'POST') {
    return Response.json({ error: { message: 'Method not allowed', type: 'invalid_request_error' } }, { status: 405 });
  }
  const handler = POST_ROUTE_TABLE[pathname];
  if (!handler) {
    return Response.json({ error: { message: `Unknown route: ${pathname}`, type: 'not_found_error' } }, { status: 404 });
  }
  return handler(req, ctx);
}

function resolveBridgeModel(options: GeminiBridgeOptions, requestedModel?: string): string {
  if (options.forceModel) return options.forceModel;
  if (requestedModel && requestedModel.trim().length > 0) return requestedModel.trim();
  return options.defaultModel ?? DEFAULT_MODEL;
}

function createBridgeContext(
  options: GeminiBridgeOptions,
  stats: BridgeStats,
  callNames: Map<string, string>,
  thoughtSignatures: Map<string, string>,
): GeminiBridgeContext {
  const apiBaseUrl = options.apiBaseUrl ?? DEFAULT_API_BASE;
  const fetchImpl = options.fetchImpl ?? fetch;
  const rememberCall = (id: string, name: string, signature?: string) => {
    callNames.set(id, name);
    if (signature) thoughtSignatures.set(id, signature);
  };

  return {
    resolveModel: (requestedModel) => resolveBridgeModel(options, requestedModel),
    rememberCallName: (callId, name) => callNames.set(callId, name),
    getCallName: (callId) => callNames.get(callId),
    rememberThoughtSignature: (callId, sig) => thoughtSignatures.set(callId, sig),
    getThoughtSignature: (callId) => thoughtSignatures.get(callId),
    invokeGemini: async (requestedModel, payload, idPrefix) => {
      const model = resolveBridgeModel(options, requestedModel);
      if (stats.firstRequestAtMs === null) stats.firstRequestAtMs = Date.now();
      stats.requestCount += 1;
      const startedAt = performance.now();
      const upstream = await callUpstreamGemini(fetchImpl, apiBaseUrl, options.apiKey, model, payload);
      stats.totalLlmMs += Math.round(performance.now() - startedAt);
      if (!upstream.ok) return recordBridgeError(stats, upstream.status, upstream.message);
      const candidate = upstream.body.candidates?.[0];
      const { text, toolCalls } = extractResponseParts(candidate?.content?.parts ?? [], idPrefix, rememberCall);
      const usage = extractGeminiUsage(upstream.body.usageMetadata);
      updateStatsFromSuccess(stats, usage, toolCalls.length);
      return { ok: true, model, text, toolCalls, finishReason: candidate?.finishReason ?? 'STOP', usage };
    },
  };
}

export function startGeminiProtocolBridge(options: GeminiBridgeOptions): GeminiProtocolBridge {
  const host = options.host ?? '127.0.0.1';
  const stats = createEmptyStats();
  const callNames = new Map<string, string>();
  const thoughtSignatures = new Map<string, string>();
  const ctx = createBridgeContext(options, stats, callNames, thoughtSignatures);

  const server = Bun.serve({
    hostname: host,
    port: options.port ?? 0,
    fetch: (req) => routeBridgeRequest(req, ctx),
  });

  const boundPort = server.port ?? 0;
  return {
    url: `http://${host}:${boundPort}`,
    port: boundPort,
    close: () => {
      server.stop(true);
    },
    resetStats: () => {
      Object.assign(stats, createEmptyStats());
      callNames.clear();
      thoughtSignatures.clear();
    },
    getStats: () => ({ ...stats, errors: [...stats.errors] }),
  };
}
