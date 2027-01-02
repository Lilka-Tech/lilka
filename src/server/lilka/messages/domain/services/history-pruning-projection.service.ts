import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import type { ModelMessage } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { DotAgentsHistoryPruneCandidate, DotAgentsHistoryPruneOperation } from '@/shared/dotagents-sdk';
import type { AgentCapabilityModelsConfig } from '@/shared/models/capability-defaults.schema';

const CONSERVATIVE_CHARS_PER_TOKEN = 3.2;
const MAX_PREVIEW_CHARS = 240;
const MAX_TRACKED_CONVERSATIONS = 512;
export const NATIVE_WATERMARK_RATIO = 0.55;
export const NATIVE_ABSOLUTE_TOKEN_WATERMARK = 200_000;
export const NATIVE_HYSTERESIS_DELTA_TOKENS = 40_000;
const NATIVE_PROTECTED_RECENT_TURNS = 2;
const NATIVE_PROTECTED_RECENT_STEPS = 6;
const NATIVE_MASKABLE_TOOL_RESULT_CHARS = 4 * 1024;
const PROXY_TOOL_NAMES = new Set(['execute_tools', 'execute_tool']);
const FILE_READ_TOOL_NAMES = new Set(['file_read', 'file_read_range', 'read_file', 'view_file', 'cat']);

export interface HistoryPruneProjectionInput {
  readonly messages: ModelMessage[];
  readonly contextWindow: number;
  readonly staticOverheadTokens?: number;
  readonly currentGoal: string;
  readonly stepNumber: number;
  readonly isMidTurn: boolean;
  readonly projectId?: string | null;
  readonly agentId?: string | null;
  readonly agentName?: string | null;
  readonly agentModels?: AgentCapabilityModelsConfig | null;
  readonly activeModel?: AiModelConfig | null;
  readonly conversationId?: string | null;
  readonly taskId?: string | null;
  readonly runId?: string | null;
  readonly signal?: AbortSignal;
}

export interface HistoryPruneProjectionOutcome {
  readonly messages: ModelMessage[];
  readonly appliedOperations: number;
  readonly estimatedTokensBefore: number;
  readonly estimatedTokensAfter: number;
}

function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / CONSERVATIVE_CHARS_PER_TOKEN);
}

function serializeValueForEstimate(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function estimateModelMessagesTokens(messages: readonly ModelMessage[]): number {
  let total = 0;
  for (const message of messages) {
    if (typeof message.content === 'string') {
      total += estimateTextTokens(message.content) + 4;
      continue;
    }
    if (Array.isArray(message.content)) {
      for (const part of message.content) {
        total += estimateTextTokens(serializeValueForEstimate(part));
      }
      total += 4;
    }
  }
  return total;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function extractFilePathHint(input: unknown): string | undefined {
  const record = asRecord(input);
  if (!record) return undefined;
  for (const key of ['path', 'filePath', 'file', 'targetPath', 'AbsolutePath', 'Path']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

const PROXY_NESTED_ARG_KEYS = ['args', 'arguments', 'parameters'] as const;

function extractNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function findNestedProxyArgs(inputRecord: Record<string, unknown>): Record<string, unknown> | null {
  for (const key of PROXY_NESTED_ARG_KEYS) {
    const nested = asRecord(inputRecord[key]);
    if (nested) return nested;
  }
  return null;
}

function unwrapProxyToolCall(baseName: string, inputRecord: Record<string, unknown>): { toolName: string; filePathHint?: string } {
  const innerName = extractNonEmptyString(inputRecord.name) ?? baseName;
  const nestedArgs = findNestedProxyArgs(inputRecord);
  return { toolName: innerName, filePathHint: extractFilePathHint(nestedArgs) ?? extractFilePathHint(inputRecord) };
}

function unwrapToolCallTarget(rawToolName: unknown, rawInput: unknown): { toolName?: string; filePathHint?: string } {
  const baseName = typeof rawToolName === 'string' ? rawToolName : undefined;
  const inputRecord = asRecord(rawInput);
  if (baseName && PROXY_TOOL_NAMES.has(baseName) && inputRecord) {
    return unwrapProxyToolCall(baseName, inputRecord);
  }
  return { toolName: baseName, filePathHint: extractFilePathHint(rawInput) };
}

function resolveCandidateToolName(partToolName: unknown, callMetaToolName?: string): string | undefined {
  const raw = typeof partToolName === 'string' ? partToolName : undefined;
  if (raw && PROXY_TOOL_NAMES.has(raw) && callMetaToolName) return callMetaToolName;
  return raw ?? callMetaToolName;
}

function computeUserTurnAges(messages: readonly ModelMessage[]): number[] {
  let totalUserTurns = 0;
  for (const message of messages) {
    if (message.role === 'user') totalUserTurns += 1;
  }
  const ages: number[] = [];
  let seenUserTurns = 0;
  for (const message of messages) {
    if (message.role === 'user') seenUserTurns += 1;
    ages.push(Math.max(0, totalUserTurns - seenUserTurns));
  }
  return ages;
}

function computeStepDistancesFromLatest(messages: readonly ModelMessage[]): number[] {
  const distances = new Array<number>(messages.length).fill(0);
  let stepsFromEnd = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    distances[index] = stepsFromEnd;
    if (messages[index]?.role === 'tool') {
      stepsFromEnd += 1;
    }
  }
  return distances;
}

function extractToolResultText(part: Record<string, unknown>): { text: string; isError: boolean } {
  const output = part.output;
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    const outputType = typeof record.type === 'string' ? record.type : '';
    const isError = outputType.includes('error') || Boolean(part.isError);
    const value = 'value' in record ? record.value : record;
    return { text: serializeValueForEstimate(value), isError };
  }
  if ('result' in part) {
    return { text: serializeValueForEstimate(part.result), isError: Boolean(part.isError) };
  }
  return { text: serializeValueForEstimate(output), isError: Boolean(part.isError) };
}

type CallMetadata = { toolName?: string; filePathHint?: string; isError?: boolean };

function recordCallMetadataPart(rawPart: unknown, callMetadataById: Map<string, CallMetadata>): void {
  const part = asRecord(rawPart);
  if (!part || typeof part.toolCallId !== 'string') return;
  if (part.type === 'tool-call') {
    callMetadataById.set(part.toolCallId, unwrapToolCallTarget(part.toolName, part.input ?? part.args));
    return;
  }
  if (part.type === 'tool-result') {
    const existing = callMetadataById.get(part.toolCallId) ?? {};
    callMetadataById.set(part.toolCallId, { ...existing, isError: extractToolResultText(part).isError });
  }
}

function collectCallMetadataById(messages: readonly ModelMessage[]): Map<string, CallMetadata> {
  const callMetadataById = new Map<string, CallMetadata>();
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const rawPart of message.content) {
      recordCallMetadataPart(rawPart, callMetadataById);
    }
  }
  return callMetadataById;
}

function toReasoningPruneCandidate(part: Record<string, unknown>, messageIndex: number, partIndex: number, ageTurns: number): DotAgentsHistoryPruneCandidate {
  const text = typeof part.text === 'string' ? part.text : serializeValueForEstimate(part);
  return {
    messageIndex,
    partIndex,
    kind: 'reasoning',
    charLength: text.length,
    estimatedTokens: estimateTextTokens(text),
    ageTurns,
    preview: text.slice(0, MAX_PREVIEW_CHARS),
  };
}

function toToolCallPruneCandidate(
  part: Record<string, unknown>,
  toolCallId: string,
  messageIndex: number,
  partIndex: number,
  ageTurns: number,
  callMeta: CallMetadata,
): DotAgentsHistoryPruneCandidate {
  const serialized = serializeValueForEstimate(part.input ?? part.args);
  return {
    messageIndex,
    partIndex,
    kind: 'tool-call-input',
    toolCallId,
    toolName: resolveCandidateToolName(part.toolName, callMeta.toolName),
    charLength: serialized.length,
    estimatedTokens: estimateTextTokens(serialized),
    ageTurns,
    isError: callMeta.isError,
    filePathHint: callMeta.filePathHint,
    preview: serialized.slice(0, MAX_PREVIEW_CHARS),
  };
}

function toToolResultPruneCandidate(
  part: Record<string, unknown>,
  toolCallId: string,
  messageIndex: number,
  partIndex: number,
  ageTurns: number,
  callMeta: CallMetadata,
): DotAgentsHistoryPruneCandidate {
  const { text, isError } = extractToolResultText(part);
  return {
    messageIndex,
    partIndex,
    kind: 'tool-result',
    toolCallId,
    toolName: resolveCandidateToolName(part.toolName, callMeta.toolName),
    charLength: text.length,
    estimatedTokens: estimateTextTokens(text),
    ageTurns,
    isError,
    filePathHint: callMeta.filePathHint,
    preview: text.slice(0, MAX_PREVIEW_CHARS),
  };
}

function toPruneCandidate(
  part: Record<string, unknown>,
  messageIndex: number,
  partIndex: number,
  ageTurns: number,
  callMetadataById: ReadonlyMap<string, CallMetadata>,
): DotAgentsHistoryPruneCandidate | null {
  if (part.type === 'reasoning') return toReasoningPruneCandidate(part, messageIndex, partIndex, ageTurns);
  if (typeof part.toolCallId !== 'string') return null;
  const callMeta = callMetadataById.get(part.toolCallId) ?? {};
  if (part.type === 'tool-call') return toToolCallPruneCandidate(part, part.toolCallId, messageIndex, partIndex, ageTurns, callMeta);
  if (part.type === 'tool-result') return toToolResultPruneCandidate(part, part.toolCallId, messageIndex, partIndex, ageTurns, callMeta);
  return null;
}

export function extractHistoryPruneCandidates(messages: readonly ModelMessage[]): DotAgentsHistoryPruneCandidate[] {
  const ages = computeUserTurnAges(messages);
  const callMetadataById = collectCallMetadataById(messages);
  const candidates: DotAgentsHistoryPruneCandidate[] = [];

  for (let messageIndex = 0; messageIndex < messages.length; messageIndex += 1) {
    const message = messages[messageIndex];
    if (!Array.isArray(message.content)) continue;
    const ageTurns = ages[messageIndex] ?? 0;

    for (let partIndex = 0; partIndex < message.content.length; partIndex += 1) {
      const part = asRecord(message.content[partIndex]);
      if (!part) continue;
      const candidate = toPruneCandidate(part, messageIndex, partIndex, ageTurns, callMetadataById);
      if (candidate) candidates.push(candidate);
    }
  }

  return candidates;
}

function resolveHysteresisDelta(contextWindow: number): number {
  return Math.min(NATIVE_HYSTERESIS_DELTA_TOKENS, Math.max(1_000, Math.floor(contextWindow * 0.15)));
}

function shouldTriggerNativePrune(totalTokens: number, contextWindow: number, lastPrunedAtTokens?: number): boolean {
  const threshold = Math.min(Math.floor(contextWindow * NATIVE_WATERMARK_RATIO), NATIVE_ABSOLUTE_TOKEN_WATERMARK);
  if (totalTokens < threshold) return false;
  if (lastPrunedAtTokens === undefined) return true;
  return totalTokens - lastPrunedAtTokens >= resolveHysteresisDelta(contextWindow);
}

function pruneOperationKey(operation: DotAgentsHistoryPruneOperation): string {
  if (operation.op === 'drop_reasoning') {
    return `drop_reasoning:${operation.messageIndex}:${operation.partIndex}`;
  }
  return `${operation.op}:${operation.toolCallId}`;
}

function appendUniqueOperations(target: DotAgentsHistoryPruneOperation[], seen: Set<string>, source: readonly DotAgentsHistoryPruneOperation[]): void {
  for (const operation of source) {
    const key = pruneOperationKey(operation);
    if (seen.has(key)) continue;
    seen.add(key);
    target.push(operation);
  }
}

function mergePruneOperationsMonotonically(
  frozenOps: readonly DotAgentsHistoryPruneOperation[],
  freshOps: readonly DotAgentsHistoryPruneOperation[],
): DotAgentsHistoryPruneOperation[] {
  const seen = new Set<string>();
  const merged: DotAgentsHistoryPruneOperation[] = [];
  appendUniqueOperations(merged, seen, frozenOps);
  appendUniqueOperations(merged, seen, freshOps);
  return merged;
}

function collectNativeReasoningDropOps(items: readonly DotAgentsHistoryPruneCandidate[], stepDistances: readonly number[]): DotAgentsHistoryPruneOperation[] {
  const operations: DotAgentsHistoryPruneOperation[] = [];
  for (const item of items) {
    if (item.kind !== 'reasoning') continue;
    const oldTurn = item.ageTurns >= NATIVE_PROTECTED_RECENT_TURNS;
    const oldStep = (stepDistances[item.messageIndex] ?? 0) >= NATIVE_PROTECTED_RECENT_STEPS;
    if (oldTurn || oldStep) {
      operations.push({ op: 'drop_reasoning', messageIndex: item.messageIndex, partIndex: item.partIndex });
    }
  }
  return operations;
}

type FileReadPruneCandidate = DotAgentsHistoryPruneCandidate & {
  toolCallId: string;
  filePathHint: string;
  toolName: string;
};

function isFileReadToolResult(item: DotAgentsHistoryPruneCandidate): item is FileReadPruneCandidate {
  if (item.kind !== 'tool-result' || !item.toolCallId || !item.filePathHint) return false;
  return typeof item.toolName === 'string' && FILE_READ_TOOL_NAMES.has(item.toolName);
}

function indexLatestFileReadByPath(items: readonly DotAgentsHistoryPruneCandidate[]): Map<string, string> {
  const latestReadByPath = new Map<string, string>();
  for (const item of items) {
    if (isFileReadToolResult(item) && !item.isError) {
      latestReadByPath.set(item.filePathHint, item.toolCallId);
    }
  }
  return latestReadByPath;
}

function buildSupersededReadMaskOp(
  item: DotAgentsHistoryPruneCandidate,
  latestReadByPath: ReadonlyMap<string, string>,
): Extract<DotAgentsHistoryPruneOperation, { op: 'mask_tool_result' }> | null {
  if (!isFileReadToolResult(item)) return null;
  const latestId = latestReadByPath.get(item.filePathHint);
  if (!latestId || latestId === item.toolCallId) return null;
  const replacement = `[pruned superseded file_read ${item.filePathHint}]`;
  if (item.charLength <= replacement.length) return null;
  return { op: 'mask_tool_result', toolCallId: item.toolCallId, replacement };
}

function collectNativeSupersededReadOps(items: readonly DotAgentsHistoryPruneCandidate[], maskedCallIds: Set<string>): DotAgentsHistoryPruneOperation[] {
  const latestReadByPath = indexLatestFileReadByPath(items);
  const operations: DotAgentsHistoryPruneOperation[] = [];
  for (const item of items) {
    const operation = buildSupersededReadMaskOp(item, latestReadByPath);
    if (!operation) continue;
    operations.push(operation);
    maskedCallIds.add(operation.toolCallId);
  }
  return operations;
}

function collectNativeOldLargeResultOps(
  items: readonly DotAgentsHistoryPruneCandidate[],
  stepDistances: readonly number[],
  maskedCallIds: ReadonlySet<string>,
): DotAgentsHistoryPruneOperation[] {
  const operations: DotAgentsHistoryPruneOperation[] = [];
  for (const item of items) {
    if (item.kind !== 'tool-result' || !item.toolCallId || maskedCallIds.has(item.toolCallId)) continue;
    const stepsAgo = stepDistances[item.messageIndex] ?? 0;
    if (stepsAgo < NATIVE_PROTECTED_RECENT_STEPS) continue;
    if (item.charLength <= NATIVE_MASKABLE_TOOL_RESULT_CHARS) continue;
    const replacement = `[pruned tool_result: ${item.toolName ?? 'tool'} (${item.charLength} chars) — re-run tool if exact output is needed]`;
    operations.push({ op: 'mask_tool_result', toolCallId: item.toolCallId, replacement });
  }
  return operations;
}

function planNativeDeterministicPrune(
  messages: readonly ModelMessage[],
  items: readonly DotAgentsHistoryPruneCandidate[],
  totalTokens: number,
  contextWindow: number,
  lastPrunedAtTokens?: number,
): DotAgentsHistoryPruneOperation[] {
  if (!shouldTriggerNativePrune(totalTokens, contextWindow, lastPrunedAtTokens)) return [];
  const stepDistances = computeStepDistancesFromLatest(messages);
  const maskedCallIds = new Set<string>();
  return [
    ...collectNativeReasoningDropOps(items, stepDistances),
    ...collectNativeSupersededReadOps(items, maskedCallIds),
    ...collectNativeOldLargeResultOps(items, stepDistances, maskedCallIds),
  ];
}

function replaceToolResultContent(part: Record<string, unknown>, replacement: string): Record<string, unknown> {
  if (part.output && typeof part.output === 'object' && !Array.isArray(part.output)) {
    const existingOutput = part.output as Record<string, unknown>;
    const nextType = existingOutput.type === 'error-text' ? 'error-text' : 'text';
    return {
      ...part,
      output: { type: nextType, value: replacement },
    };
  }
  if ('result' in part) {
    return { ...part, result: replacement };
  }
  return {
    ...part,
    output: { type: 'text', value: replacement },
  };
}

interface IndexedPruneOperations {
  readonly dropReasoningKeys: ReadonlySet<string>;
  readonly maskByCallId: ReadonlyMap<string, string>;
  readonly compactInputByCallId: ReadonlyMap<string, Record<string, unknown>>;
}

function indexHistoryPruneOperations(operations: readonly DotAgentsHistoryPruneOperation[]): IndexedPruneOperations {
  const dropReasoningKeys = new Set<string>();
  const maskByCallId = new Map<string, string>();
  const compactInputByCallId = new Map<string, Record<string, unknown>>();

  for (const operation of operations) {
    if (operation.op === 'drop_reasoning') {
      dropReasoningKeys.add(`${operation.messageIndex}:${operation.partIndex}`);
    } else if (operation.op === 'mask_tool_result' && operation.toolCallId) {
      maskByCallId.set(operation.toolCallId, operation.replacement);
    } else if (operation.op === 'compact_tool_input' && operation.toolCallId) {
      compactInputByCallId.set(operation.toolCallId, operation.replacementInput);
    }
  }

  return { dropReasoningKeys, maskByCallId, compactInputByCallId };
}

function tryMaskToolResultPart(part: Record<string, unknown>, maskByCallId: ReadonlyMap<string, string>): Record<string, unknown> | null {
  if (part.type !== 'tool-result' || typeof part.toolCallId !== 'string') return null;
  const replacement = maskByCallId.get(part.toolCallId);
  return replacement !== undefined ? replaceToolResultContent(part, replacement) : null;
}

function tryCompactToolCallPart(
  part: Record<string, unknown>,
  compactInputByCallId: ReadonlyMap<string, Record<string, unknown>>,
): Record<string, unknown> | null {
  if (part.type !== 'tool-call' || typeof part.toolCallId !== 'string') return null;
  const replacementInput = compactInputByCallId.get(part.toolCallId);
  if (replacementInput === undefined) return null;
  return {
    ...part,
    ...('input' in part ? { input: replacementInput } : { args: replacementInput }),
  };
}

function projectPrunedPart(
  rawPart: unknown,
  messageIndex: number,
  partIndex: number,
  indexed: IndexedPruneOperations,
): { applied: boolean; drop?: boolean; value?: unknown } {
  if (!rawPart || typeof rawPart !== 'object') return { applied: false, value: rawPart };
  const part = rawPart as Record<string, unknown>;
  if (part.type === 'reasoning' && indexed.dropReasoningKeys.has(`${messageIndex}:${partIndex}`)) {
    return { applied: true, drop: true };
  }
  const maskedResult = tryMaskToolResultPart(part, indexed.maskByCallId);
  if (maskedResult) return { applied: true, value: maskedResult };
  const compactedCall = tryCompactToolCallPart(part, indexed.compactInputByCallId);
  if (compactedCall) return { applied: true, value: compactedCall };
  return { applied: false, value: rawPart };
}

function projectPrunedMessage(message: ModelMessage, messageIndex: number, indexed: IndexedPruneOperations): { message: ModelMessage; appliedCount: number } {
  if (!Array.isArray(message.content)) return { message, appliedCount: 0 };

  let appliedCount = 0;
  const nextParts: unknown[] = [];
  for (let partIndex = 0; partIndex < message.content.length; partIndex += 1) {
    const projected = projectPrunedPart(message.content[partIndex], messageIndex, partIndex, indexed);
    if (projected.applied) appliedCount += 1;
    if (!projected.drop) nextParts.push(projected.value);
  }

  if (nextParts.length === 0 && message.role === 'assistant') {
    nextParts.push({ type: 'text', text: '[pruned reasoning]' });
  }

  return {
    message: {
      ...message,
      content: nextParts,
    } as ModelMessage,
    appliedCount,
  };
}

export function applyHistoryPruneOperations(
  messages: readonly ModelMessage[],
  operations: readonly DotAgentsHistoryPruneOperation[],
): { messages: ModelMessage[]; appliedCount: number } {
  if (operations.length === 0) {
    return { messages: [...messages], appliedCount: 0 };
  }

  const indexed = indexHistoryPruneOperations(operations);
  let appliedCount = 0;
  const projected: ModelMessage[] = [];

  for (let messageIndex = 0; messageIndex < messages.length; messageIndex += 1) {
    const result = projectPrunedMessage(messages[messageIndex], messageIndex, indexed);
    appliedCount += result.appliedCount;
    projected.push(result.message);
  }

  return { messages: projected, appliedCount };
}

function optionalValue<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}

function nullableValue<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function noOpPruneOutcome(messages: ModelMessage[], estimatedTokensBefore: number): HistoryPruneProjectionOutcome {
  return {
    messages,
    appliedOperations: 0,
    estimatedTokensBefore,
    estimatedTokensAfter: estimatedTokensBefore,
  };
}

function buildHookPruneEvent(input: HistoryPruneProjectionInput) {
  return {
    boundary: 'context' as const,
    phase: 'before' as const,
    operationKind: 'prune' as const,
    operationId: `history-prune:${input.stepNumber}:${randomUUID()}`,
    runId: optionalValue(input.runId),
    planRevision: 0,
    projectId: optionalValue(input.projectId),
    agentId: optionalValue(input.agentId),
    agentName: optionalValue(input.agentName),
    agentModels: nullableValue(input.agentModels),
    activeModel: nullableValue(input.activeModel),
    conversationId: optionalValue(input.conversationId),
    taskId: optionalValue(input.taskId),
    signal: input.signal,
  };
}

function buildHookPruneState(
  input: HistoryPruneProjectionInput,
  items: readonly DotAgentsHistoryPruneCandidate[],
  estimatedTokensBefore: number,
  utilizationRatio: number,
  lastPrunedAtTokens?: number,
) {
  return {
    context: {
      tokenCount: estimatedTokensBefore,
      estimatedTokens: estimatedTokensBefore,
      contextWindow: input.contextWindow,
      utilizationRatio,
      stepNumber: input.stepNumber,
      isMidTurn: input.isMidTurn,
      currentGoal: input.currentGoal,
      ...(lastPrunedAtTokens !== undefined ? { lastPrunedAtTokens } : {}),
      items,
    },
  };
}

interface WatermarkCacheEntry {
  readonly lastPrunedAtTokens: number;
  readonly frozenOps: readonly DotAgentsHistoryPruneOperation[];
  readonly messageCount: number;
}

@Injectable()
export class HistoryPruningProjectionService {
  private readonly watermarkCache = new Map<string, WatermarkCacheEntry>();

  constructor(
    @InjectPinoLogger(HistoryPruningProjectionService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly hookSink?: ScopedLifecycleSink,
  ) {}

  clearConversationWatermark(conversationId: string): void {
    this.watermarkCache.delete(conversationId);
  }

  pruneOutboundMessages(input: HistoryPruneProjectionInput): Promise<HistoryPruneProjectionOutcome> {
    const staticOverheadTokens = Math.max(0, Math.trunc(input.staticOverheadTokens ?? 0));
    const estimatedTokensBefore = estimateModelMessagesTokens(input.messages) + staticOverheadTokens;
    if (input.contextWindow <= 0 || input.messages.length === 0) {
      return Promise.resolve(noOpPruneOutcome(input.messages, estimatedTokensBefore));
    }

    const items = extractHistoryPruneCandidates(input.messages);
    if (items.length === 0) {
      return Promise.resolve(noOpPruneOutcome(input.messages, estimatedTokensBefore));
    }

    return this.pruneCandidatesWithWatermark(input, items, estimatedTokensBefore, staticOverheadTokens);
  }

  private async pruneCandidatesWithWatermark(
    input: HistoryPruneProjectionInput,
    items: readonly DotAgentsHistoryPruneCandidate[],
    estimatedTokensBefore: number,
    staticOverheadTokens: number,
  ): Promise<HistoryPruneProjectionOutcome> {
    const cacheKey = optionalValue(input.conversationId) ?? optionalValue(input.runId) ?? '';
    const cached = this.lookupWatermarkEntry(cacheKey, input.messages.length);
    if (cached && this.isWithinHysteresisBand(cached, estimatedTokensBefore, input.contextWindow)) {
      return this.applyAndBuildOutcome(input.messages, cached.frozenOps, estimatedTokensBefore, staticOverheadTokens);
    }

    const freshOps = await this.resolvePruneOperations(input, items, estimatedTokensBefore, cached?.lastPrunedAtTokens);
    const operations = cached ? mergePruneOperationsMonotonically(cached.frozenOps, freshOps) : freshOps;
    if (operations.length === 0) {
      return noOpPruneOutcome(input.messages, estimatedTokensBefore);
    }

    const outcome = this.applyAndBuildOutcome(input.messages, operations, estimatedTokensBefore, staticOverheadTokens);
    this.recordWatermarkIfApplied(cacheKey, outcome.appliedOperations, estimatedTokensBefore, operations, input.messages.length);
    return outcome;
  }

  private lookupWatermarkEntry(cacheKey: string, currentMessageCount: number): WatermarkCacheEntry | undefined {
    if (!cacheKey) return undefined;
    const entry = this.watermarkCache.get(cacheKey);
    if (!entry) return undefined;
    if (currentMessageCount < entry.messageCount) {
      this.watermarkCache.delete(cacheKey);
      return undefined;
    }
    return entry;
  }

  private isWithinHysteresisBand(entry: WatermarkCacheEntry, estimatedTokensBefore: number, contextWindow: number): boolean {
    if (entry.frozenOps.length === 0) return false;
    return estimatedTokensBefore - entry.lastPrunedAtTokens < resolveHysteresisDelta(contextWindow);
  }

  private recordWatermarkIfApplied(
    cacheKey: string,
    appliedOperations: number,
    lastPrunedAtTokens: number,
    frozenOps: readonly DotAgentsHistoryPruneOperation[],
    messageCount: number,
  ): void {
    if (appliedOperations > 0 && cacheKey) {
      this.recordWatermark(cacheKey, { lastPrunedAtTokens, frozenOps, messageCount });
    }
  }

  private applyAndBuildOutcome(
    messages: ModelMessage[],
    operations: readonly DotAgentsHistoryPruneOperation[],
    estimatedTokensBefore: number,
    staticOverheadTokens: number,
  ): HistoryPruneProjectionOutcome {
    const applied = applyHistoryPruneOperations(messages, operations);
    const estimatedTokensAfter = estimateModelMessagesTokens(applied.messages) + staticOverheadTokens;
    return {
      messages: applied.messages,
      appliedOperations: applied.appliedCount,
      estimatedTokensBefore,
      estimatedTokensAfter,
    };
  }

  private async resolvePruneOperations(
    input: HistoryPruneProjectionInput,
    items: readonly DotAgentsHistoryPruneCandidate[],
    estimatedTokensBefore: number,
    lastPrunedAtTokens?: number,
  ): Promise<DotAgentsHistoryPruneOperation[]> {
    const utilizationRatio = estimatedTokensBefore / input.contextWindow;
    const hookOperations = await this.runHookPrune(input, items, estimatedTokensBefore, utilizationRatio, lastPrunedAtTokens);
    if (hookOperations.length > 0) return hookOperations;
    return planNativeDeterministicPrune(input.messages, items, estimatedTokensBefore, input.contextWindow, lastPrunedAtTokens);
  }

  private async runHookPrune(
    input: HistoryPruneProjectionInput,
    items: readonly DotAgentsHistoryPruneCandidate[],
    estimatedTokensBefore: number,
    utilizationRatio: number,
    lastPrunedAtTokens?: number,
  ): Promise<DotAgentsHistoryPruneOperation[]> {
    if (!this.hookSink) return [];
    try {
      const state = await this.hookSink.execute(
        buildHookPruneEvent(input),
        buildHookPruneState(input, items, estimatedTokensBefore, utilizationRatio, lastPrunedAtTokens),
      );
      return Array.isArray(state.pruneOperations) ? (state.pruneOperations as DotAgentsHistoryPruneOperation[]) : [];
    } catch (error) {
      this.logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'History pruning hook failed; falling back to native pruning');
      return [];
    }
  }

  private recordWatermark(key: string, entry: WatermarkCacheEntry): void {
    if (this.watermarkCache.size >= MAX_TRACKED_CONVERSATIONS) {
      const oldestKey = this.watermarkCache.keys().next().value;
      if (oldestKey) this.watermarkCache.delete(oldestKey);
    }
    this.watermarkCache.set(key, entry);
  }
}
