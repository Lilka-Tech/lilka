import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { collectPresentationSecrets, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';
import type { LilkaContextSnapshotLike, LilkaResponsePartBatchLike, LilkaTraceEventLike } from './lilkaTraceToAgentPrism';

export type DshNodeKind = 'hook' | 'llm' | 'tool' | 'station' | 'event';
export type DshNodeStatus = 'success' | 'error' | 'pending' | 'blocked' | 'mutated';

export interface DshHookMutation {
  kind: string;
  section?: string;
  target?: string;
  content?: string;
  charsAdded?: number;
  patchedKeys?: string[];
  before?: unknown;
  after?: unknown;
  reason?: string;
  recovered?: boolean;
}

export interface DshHookData {
  hookRef: string;
  hookName: string;
  eventName: string;
  outcome: 'passed' | 'mutated' | 'injected' | 'blocked' | 'failed' | 'skipped';
  executor: string;
  sourceScope: string;
  timingMs: number | null;
  attempt: number;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  mutations: DshHookMutation[];
  rawResult?: unknown;
  error?: string | null;
  injectedCharsTotal: number;
  summaryBadge: string;
  toolCallId?: string | null;
}

export interface DshProviderRequestStep {
  stepIndex: number;
  capturedAt?: string;
  body: unknown;
}

export interface DshLlmData {
  modelCallId: string;
  modelName: string | null;
  requestJson: Record<string, unknown> | null;
  exactProviderRequest: unknown | null;
  providerRequestSteps: DshProviderRequestStep[];
  systemPrompt: string | null;
  instructionContexts: unknown[];
  messages: unknown[];
  tools: unknown[];
  callSettings: Record<string, unknown> | null;
  providerEnvelope: Record<string, unknown> | null;
  promptOriginal: string | null;
  promptEffective: string | null;
  reasoningText: string;
  outputText: string;
  usage: {
    inputTokens?: number;
    outputTokens?: number;
    cachedInputTokens?: number;
    totalTokens?: number;
    costUsd?: number;
  } | null;
  transportCaptureLevel?: string | null;
}

export interface DshToolData {
  toolCallId: string;
  toolName: string;
  input: unknown;
  output: unknown;
  error: string | null;
  relatedHookIds: string[];
}

export interface DshTimelineNode {
  id: string;
  kind: DshNodeKind;
  title: string;
  subtitle?: string;
  badgeText?: string;
  status: DshNodeStatus;
  startMs: number;
  endMs: number;
  durationMs: number;
  sequence: number;
  stepId?: string | null;
  messageId?: string | null;
  hook?: DshHookData;
  llm?: DshLlmData;
  tool?: DshToolData;
  inputPreview?: unknown;
  outputPreview?: unknown;
  rawEvents: unknown[];
  children?: DshTimelineNode[];
}

export interface DshInspectorModel {
  nodes: DshTimelineNode[];
  minStartMs: number;
  maxEndMs: number;
  totalDurationMs: number;
  stats: {
    totalNodes: number;
    hookCount: number;
    mutatedHookCount: number;
    llmCount: number;
    toolCount: number;
    errorCount: number;
    totalTokens: number;
    totalCostUsd: number;
  };
  initialSelectedId: string | null;
}

function toMs(value?: string | Date | null, fallback = 0): number {
  if (!value) return fallback;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTraceOutputRecord(rawOutput: unknown): Record<string, unknown> | null {
  if (isRecord(rawOutput)) return rawOutput;
  if (typeof rawOutput !== 'string' || !rawOutput.trim().startsWith('{')) return null;
  try {
    const candidate = JSON.parse(rawOutput) as unknown;
    return isRecord(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function formatTraceBadges(rawEntry: Record<string, unknown>): string | undefined {
  const badges: string[] = [];
  if (typeof rawEntry.confidence === 'number') badges.push(`conf ${Math.round(rawEntry.confidence * 100)}%`);
  if (typeof rawEntry.stopProbability === 'number') badges.push(`stop ${Math.round(rawEntry.stopProbability * 100)}%`);
  if (typeof rawEntry.beamSize === 'number') badges.push(`beam ${rawEntry.beamSize}`);
  if (typeof rawEntry.shardCount === 'number') badges.push(`shards ${rawEntry.shardCount}`);
  if (typeof rawEntry.relevanceScore === 'number') badges.push(`score ${rawEntry.relevanceScore.toFixed(1)}/4`);
  return badges.join(' · ') || undefined;
}

function readTraceString(raw: Record<string, unknown>, key: string, fallback = ''): string {
  return typeof raw[key] === 'string' ? raw[key] : fallback;
}

function readTraceNumber(raw: Record<string, unknown>, key: string, fallback = 0): number {
  const val = raw[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function buildTraceChildNode(
  toolNode: DshTimelineNode,
  rawEntry: Record<string, unknown>,
  idx: number,
  startMs: number,
  secrets: readonly string[],
): DshTimelineNode {
  const kind = readTraceString(rawEntry, 'kind', 'probe');
  const step = readTraceNumber(rawEntry, 'step', 0);
  const seq = readTraceNumber(rawEntry, 'sequence', idx + 1);
  const durationMs = Math.max(0, readTraceNumber(rawEntry, 'durationMs', 0));
  const toolId = readTraceString(rawEntry, 'toolId');
  const outcome = redactPresentationText(readTraceString(rawEntry, 'outcome'), secrets);
  const title = toolId ? `S1 #${step} · ${kind} · ${toolId}` : `S1 #${step} · ${kind}`;
  const redactedEntry = redactPresentationValue(rawEntry, secrets);

  return {
    id: `${toolNode.id}:s1:${seq}`,
    kind: kind === 'probe' ? 'tool' : 'event',
    title: redactPresentationText(title, secrets),
    subtitle: outcome || undefined,
    badgeText: formatTraceBadges(rawEntry),
    status: outcome.startsWith('error:') ? 'error' : 'success',
    startMs,
    endMs: startMs + durationMs,
    durationMs,
    sequence: seq,
    stepId: toolNode.stepId ?? null,
    messageId: toolNode.messageId ?? null,
    inputPreview: redactedEntry,
    outputPreview: outcome || undefined,
    rawEvents: [redactedEntry],
  };
}

function isDecisionExploreTool(toolName?: string): boolean {
  const name = (toolName ?? '').trim().toLowerCase();
  return name === 'decision_explore' || name.endsWith(':decision_explore');
}

/**
 * Expands a `decision_explore` tool result's structured `trace` array into nested
 * DSH timeline child nodes with redaction applied to all previews.
 */
function buildExplorationTraceChildren(toolNode: DshTimelineNode, secrets: readonly string[]): DshTimelineNode[] {
  if (!isDecisionExploreTool(toolNode.tool?.toolName)) return [];
  const parsedOutput = parseTraceOutputRecord(toolNode.tool?.output);
  const rawTrace = Array.isArray(parsedOutput?.trace) ? parsedOutput.trace.filter(isRecord) : [];

  let cursorMs = toolNode.startMs;
  return rawTrace.map((rawEntry, idx) => {
    const child = buildTraceChildNode(toolNode, rawEntry, idx, cursorMs, secrets);
    cursorMs = child.endMs;
    return child;
  });
}

function parseUsage(payload?: Record<string, unknown> | null): DshLlmData['usage'] {
  if (!payload) return null;
  const raw = (isRecord(payload.usage) ? payload.usage : payload) as Record<string, unknown>;
  const inputTokens = typeof raw.inputTokens === 'number' ? raw.inputTokens : undefined;
  const outputTokens = typeof raw.outputTokens === 'number' ? raw.outputTokens : undefined;
  const cachedInputTokens = typeof raw.cachedInputTokens === 'number' ? raw.cachedInputTokens : undefined;
  const totalTokens =
    typeof raw.totalTokens === 'number'
      ? raw.totalTokens
      : inputTokens !== undefined || outputTokens !== undefined
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : undefined;
  const costUsd = typeof raw.costUsd === 'number' ? raw.costUsd : undefined;
  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) return null;
  return { inputTokens, outputTokens, cachedInputTokens, totalTokens, costUsd };
}

function extractHookData(event: LilkaTraceEventLike, secrets: readonly string[]): DshHookData {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const metadata = isRecord(payload.metadata) ? payload.metadata : {};
  const inspection = isRecord(metadata.inspection) ? metadata.inspection : null;

  const hookRef = redactPresentationText(String(inspection?.hookRef ?? payload.actionId ?? payload.tieBreak ?? payload.executor ?? event.type), secrets);
  const hookName = redactPresentationText(String(inspection?.hookName ?? hookRef.split('/').pop() ?? hookRef), secrets);
  const eventName = String(inspection?.eventName ?? payload.event ?? event.type);
  const executor = String(payload.executor ?? 'hook');
  const sourceScope = String(payload.sourceScope ?? 'project');
  const timingMs = typeof payload.timingMs === 'number' ? payload.timingMs : null;
  const attempt = typeof payload.attempt === 'number' ? payload.attempt : 1;
  const error =
    typeof inspection?.error === 'string'
      ? redactPresentationText(inspection.error, secrets)
      : typeof payload.errorCode === 'string' && payload.errorCode
        ? redactPresentationText(payload.errorCode, secrets)
        : null;

  const rawMutations = Array.isArray(inspection?.mutations) ? inspection.mutations : [];
  const mutations: DshHookMutation[] = rawMutations.filter(isRecord).map((m) => redactPresentationValue(m, secrets) as unknown as DshHookMutation);

  const injectedCharsTotal = mutations.reduce(
    (sum, m) => sum + (typeof m.charsAdded === 'number' ? m.charsAdded : typeof m.content === 'string' ? m.content.length : 0),
    0,
  );

  let outcome: DshHookData['outcome'] = 'passed';
  if (typeof inspection?.outcome === 'string') {
    const o = inspection.outcome;
    if (o === 'passed' || o === 'mutated' || o === 'injected' || o === 'blocked' || o === 'failed' || o === 'skipped') {
      outcome = o;
    }
  } else if (event.type.includes('failed') || Boolean(error)) {
    outcome = 'failed';
  } else if (event.type.includes('skipped')) {
    outcome = 'skipped';
  } else if (Array.isArray(payload.effectTypes) && payload.effectTypes.length > 0) {
    outcome = payload.effectTypes.some((e) => String(e).includes('append') || String(e).includes('memory')) ? 'injected' : 'mutated';
  }

  let summaryBadge = 'Sem alteração';
  if (outcome === 'blocked') summaryBadge = 'Bloqueado';
  else if (outcome === 'failed') summaryBadge = 'Falhou';
  else if (outcome === 'skipped') summaryBadge = 'Ignorado';
  else if (injectedCharsTotal > 0) summaryBadge = `+${injectedCharsTotal.toLocaleString()} chars`;
  else if (mutations.length > 0) {
    const first = mutations[0]!;
    if (first.kind === 'tool.input.patch') summaryBadge = 'Input alterado';
    else if (first.kind === 'tool.output.patch') summaryBadge = first.recovered ? 'Erro recuperado' : 'Output alterado';
    else if (first.kind === 'context.replace') summaryBadge = 'Instruções substituídas';
    else summaryBadge = `${mutations.length} alteração(ões)`;
  } else if (Array.isArray(payload.effectTypes) && payload.effectTypes.length > 0) {
    summaryBadge = payload.effectTypes.map(String).join(', ');
  }

  return {
    hookRef,
    hookName,
    eventName,
    outcome,
    executor,
    sourceScope,
    timingMs,
    attempt,
    before: isRecord(inspection?.before) ? (redactPresentationValue(inspection.before, secrets) as Record<string, unknown>) : null,
    after: isRecord(inspection?.after) ? (redactPresentationValue(inspection.after, secrets) as Record<string, unknown>) : null,
    mutations,
    rawResult: inspection?.rawResult !== undefined ? redactPresentationValue(inspection.rawResult, secrets) : undefined,
    error,
    injectedCharsTotal,
    summaryBadge,
    toolCallId: event.toolCallId ?? null,
  };
}

function hydrateLlmFromSnapshot(snap: LilkaContextSnapshotLike | undefined, secrets: readonly string[]): Partial<DshLlmData> {
  if (!snap?.context || !isRecord(snap.context)) return {};
  const redacted = redactPresentationValue(snap.context, secrets) as Record<string, unknown>;
  const modelInput = isRecord(redacted.modelInput) ? redacted.modelInput : {};
  const requestMeta = isRecord(redacted.requestMetadata) ? redacted.requestMetadata : {};
  const promptObj = isRecord(requestMeta.prompt) ? requestMeta.prompt : {};
  const modelObj = isRecord(requestMeta.model) ? requestMeta.model : {};
  const exactProviderRequest = redacted.exactProviderRequest !== undefined ? redacted.exactProviderRequest : null;
  const rawSteps = Array.isArray(redacted.providerRequestSteps) ? redacted.providerRequestSteps : [];
  const providerRequestSteps: DshProviderRequestStep[] = rawSteps
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && entry.body !== undefined)
    .map((entry, idx) => ({
      stepIndex: typeof entry.stepIndex === 'number' ? entry.stepIndex : idx,
      capturedAt: typeof entry.capturedAt === 'string' ? entry.capturedAt : undefined,
      body: entry.body,
    }))
    .sort((a, b) => a.stepIndex - b.stepIndex);
  if (providerRequestSteps.length === 0 && exactProviderRequest !== null) {
    providerRequestSteps.push({ stepIndex: 0, body: exactProviderRequest });
  }

  return {
    requestJson: redacted,
    exactProviderRequest,
    providerRequestSteps,
    modelName: typeof modelObj.name === 'string' ? modelObj.name : typeof redacted.model === 'string' ? redacted.model : null,
    systemPrompt: typeof modelInput.systemPrompt === 'string' ? modelInput.systemPrompt : null,
    instructionContexts: Array.isArray(modelInput.instructionContexts) ? modelInput.instructionContexts : [],
    messages: Array.isArray(modelInput.messages) ? modelInput.messages : [],
    tools: Array.isArray(modelInput.tools) ? modelInput.tools : [],
    callSettings: isRecord(requestMeta.callSettings) ? requestMeta.callSettings : null,
    providerEnvelope: isRecord(requestMeta.providerEnvelope) ? requestMeta.providerEnvelope : null,
    promptOriginal: typeof promptObj.original === 'string' ? promptObj.original : null,
    promptEffective: typeof promptObj.effective === 'string' ? promptObj.effective : null,
    transportCaptureLevel: snap.transportCaptureLevel ?? (exactProviderRequest !== null ? 'exact_transport' : null),
  };
}

function extractMessagePlainText(message: TaskExecutionMessageLike): string {
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (isRecord(part) && typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (typeof message.output === 'string') return message.output;
  return '';
}

function synthesizeTimelineFromMessages(messages: TaskExecutionMessageLike[], secrets: readonly string[]): DshTimelineNode[] {
  const nodes: DshTimelineNode[] = [];
  const historyMessages: Array<{ role: string; content: string }> = [];
  let lastUserPrompt: string | null = null;
  let seq = 0;

  const firstRealMs = messages
    .map((msg) => {
      const ext = msg as TaskExecutionMessageLike & { generationStartedAt?: string | Date | null; firstPartAt?: string | Date | null };
      return toMs(ext.generationStartedAt ?? ext.firstPartAt ?? msg.createdAt);
    })
    .find((ms) => ms > 0);
  let cursorMs = firstRealMs ?? Date.now();

  for (let index = 0; index < messages.length; index += 1) {
    const rawMsg = messages[index]!;
    const msg = rawMsg as TaskExecutionMessageLike & {
      authorName?: string | null;
      modelName?: string | null;
      generationStartedAt?: string | Date | null;
      firstPartAt?: string | Date | null;
      completedAt?: string | Date | null;
      streamParts?: unknown[] | null;
    };
    const role = msg.role ?? 'assistant';
    const text = redactPresentationText(extractMessagePlainText(msg), secrets);

    if (role !== 'assistant') {
      lastUserPrompt = text;
      historyMessages.push({ role, content: text });
      const msgMs = toMs(msg.createdAt);
      if (msgMs > cursorMs) cursorMs = msgMs;
      continue;
    }

    const parts = Array.isArray(msg.streamParts) ? msg.streamParts.filter(isRecord) : [];
    let reasoningText = '';
    let streamedText = '';
    const toolMap = new Map<
      string,
      {
        toolCallId: string;
        toolName: string;
        input: unknown;
        output: unknown;
        error: string | null;
        startMs: number;
        endMs: number;
        raw: unknown[];
      }
    >();
    let toolSeq = 0;

    for (const part of parts) {
      const partType = typeof part.type === 'string' ? part.type : '';
      const partMs = toMs(typeof part.occurredAt === 'string' ? part.occurredAt : null);
      if ((partType === 'reasoning' || partType === 'reasoning-delta') && typeof part.text === 'string') {
        reasoningText += redactPresentationText(part.text, secrets);
      } else if ((partType === 'text' || partType === 'text-delta') && typeof part.text === 'string') {
        streamedText += redactPresentationText(part.text, secrets);
      } else if (partType === 'tool-call') {
        const toolCallId = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `imported-tool-${index}-${toolSeq}`;
        toolSeq += 1;
        const toolName = typeof part.toolName === 'string' && part.toolName ? part.toolName : 'tool';
        const input = redactPresentationValue(part.input ?? part.args ?? {}, secrets);
        const existing = toolMap.get(toolCallId);
        if (existing) {
          existing.input = input;
          existing.raw.push(redactPresentationValue(part, secrets));
        } else {
          toolMap.set(toolCallId, {
            toolCallId,
            toolName,
            input,
            output: undefined,
            error: null,
            startMs: partMs,
            endMs: partMs,
            raw: [redactPresentationValue(part, secrets)],
          });
        }
      } else if (partType === 'tool-result' || partType === 'tool-error') {
        const toolCallId = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `imported-tool-${index}-${Math.max(0, toolSeq - 1)}`;
        const toolName = typeof part.toolName === 'string' && part.toolName ? part.toolName : 'tool';
        const isErr = partType === 'tool-error';
        const output = !isErr ? redactPresentationValue(part.output ?? part.result, secrets) : undefined;
        const errorText = isErr ? redactPresentationText(String(part.error ?? part.output ?? 'Tool error'), secrets) : null;
        const existing = toolMap.get(toolCallId);
        if (existing) {
          if (output !== undefined) existing.output = output;
          if (errorText) existing.error = errorText;
          if (partMs > existing.endMs) existing.endMs = partMs;
          existing.raw.push(redactPresentationValue(part, secrets));
        } else {
          toolMap.set(toolCallId, {
            toolCallId,
            toolName,
            input: {},
            output,
            error: errorText,
            startMs: partMs,
            endMs: partMs,
            raw: [redactPresentationValue(part, secrets)],
          });
        }
      }
    }

    const outputText = (text || streamedText).trim();
    const rawStart = toMs(msg.generationStartedAt ?? msg.firstPartAt ?? msg.createdAt);
    const rawEnd = toMs(msg.completedAt ?? msg.createdAt);
    const startMs = rawStart > 0 && rawStart >= cursorMs ? rawStart : cursorMs;
    const estimatedDuration = Math.max(450, toolMap.size * 380 + Math.min(2_400, (outputText.length + reasoningText.length) * 2));
    const endMs = rawEnd > startMs ? rawEnd : startMs + estimatedDuration;
    const durationMs = Math.max(1, endMs - startMs);

    const toolEntries = [...toolMap.values()];
    const toolSliceMs = toolEntries.length > 0 ? Math.max(120, Math.floor((durationMs * 0.72) / toolEntries.length)) : 0;
    const childToolNodes: DshTimelineNode[] = toolEntries.map((tool, toolIdx) => {
      const fallbackStart = startMs + Math.floor(durationMs * 0.12) + toolIdx * toolSliceMs;
      const tStart = tool.startMs >= startMs && tool.startMs <= endMs ? tool.startMs : fallbackStart;
      const tEnd = tool.endMs > tStart ? tool.endMs : Math.min(endMs, tStart + Math.max(100, toolSliceMs - 20));
      seq += 1;
      const toolNode: DshTimelineNode = {
        id: `imported:tool:${msg.id ?? index}:${tool.toolCallId}`,
        kind: 'tool',
        title: tool.toolName,
        subtitle: tool.toolCallId,
        status: tool.error ? 'error' : 'success',
        startMs: tStart,
        endMs: tEnd,
        durationMs: Math.max(1, tEnd - tStart),
        sequence: seq,
        stepId: msg.stepId ?? null,
        messageId: msg.id ?? null,
        tool: {
          toolCallId: tool.toolCallId,
          toolName: tool.toolName,
          input: tool.input,
          output: tool.output,
          error: tool.error,
          relatedHookIds: [],
        },
        rawEvents: tool.raw,
      };
      const explorationChildren = buildExplorationTraceChildren(toolNode, secrets);
      if (explorationChildren.length > 0) {
        toolNode.children = explorationChildren;
        toolNode.badgeText = `S1 · ${explorationChildren.length} trace`;
      }
      return toolNode;
    });

    const usage =
      parseUsage(isRecord(msg.usage) ? msg.usage : null) ??
      parseUsage(isRecord(msg.generationMetrics) ? (msg.generationMetrics as Record<string, unknown>) : null);
    const modelName =
      typeof msg.modelName === 'string' && msg.modelName.trim()
        ? msg.modelName.trim()
        : typeof msg.authorName === 'string' && msg.authorName.trim()
          ? msg.authorName.trim()
          : null;

    const requestMessagesSnapshot = historyMessages.map((entry) => ({ role: entry.role, content: entry.content }));
    const reconstructedRequest: Record<string, unknown> = {
      source: 'reconstructed_from_history',
      ...(modelName ? { model: modelName } : {}),
      messages: requestMessagesSnapshot,
      ...(toolEntries.length > 0 ? { observedTools: [...new Set(toolEntries.map((tool) => tool.toolName))] } : {}),
    };

    const badgeParts: string[] = ['Importado'];
    if (usage?.totalTokens) badgeParts.push(`${usage.totalTokens.toLocaleString()} tok`);
    if (childToolNodes.length > 0) badgeParts.push(`${childToolNodes.length} tool${childToolNodes.length === 1 ? '' : 's'}`);

    seq += 1;
    nodes.push({
      id: `imported:llm:${msg.id ?? index}`,
      kind: 'llm',
      title: modelName ? `Turno ${nodes.length + 1} · ${modelName}` : `Turno ${nodes.length + 1} · Assistente`,
      subtitle: lastUserPrompt ? lastUserPrompt.slice(0, 88) : undefined,
      badgeText: badgeParts.join(' · '),
      status: childToolNodes.some((child) => child.status === 'error') ? 'error' : 'success',
      startMs,
      endMs,
      durationMs,
      sequence: seq,
      stepId: msg.stepId ?? null,
      messageId: msg.id ?? null,
      llm: {
        modelCallId: msg.id ?? `imported-turn-${index}`,
        modelName,
        requestJson: reconstructedRequest,
        exactProviderRequest: null,
        providerRequestSteps: [],
        systemPrompt: null,
        instructionContexts: [],
        messages: requestMessagesSnapshot,
        tools: [...new Set(toolEntries.map((tool) => ({ name: tool.toolName })))],
        callSettings: null,
        providerEnvelope: null,
        promptOriginal: lastUserPrompt,
        promptEffective: lastUserPrompt,
        reasoningText,
        outputText,
        usage,
        transportCaptureLevel: 'reconstructed_from_history',
      },
      rawEvents: [redactPresentationValue(rawMsg, secrets)],
      children: childToolNodes.length > 0 ? childToolNodes : undefined,
    });

    historyMessages.push({ role: 'assistant', content: outputText });
    cursorMs = endMs + 150;
  }

  return nodes;
}

function synthesizeTimelineFromTaskSummary(task: TaskLike, originalTaskInput: string | null | undefined, secrets: readonly string[]): DshTimelineNode[] {
  const prompt = redactPresentationText(originalTaskInput?.trim() || task.input?.trim() || '', secrets);
  const output = redactPresentationText(typeof task.output === 'string' ? task.output.trim() : '', secrets);
  if (!prompt && !output) return [];

  const startMs = toMs(task.createdAt, Date.now());
  const rawEndMs = toMs(task.updatedAt, startMs);
  const endMs = rawEndMs > startMs ? rawEndMs : startMs + 1000;
  const durationMs = Math.max(0, endMs - startMs);
  const status: DshNodeStatus = task.status === 'failed' || task.status === 'cancelled' ? 'error' : task.status === 'running' ? 'pending' : 'success';

  const requestMessages = prompt ? [{ role: 'user', content: prompt }] : [];
  const reconstructedRequest: Record<string, unknown> = {
    source: 'imported_task_summary',
    taskId: task.id,
    status: task.status,
    startedAt: new Date(startMs).toISOString(),
    finishedAt: new Date(endMs).toISOString(),
    modelInput: {
      messages: requestMessages,
      tools: [],
    },
    output,
  };

  return [
    {
      id: `task-summary:${task.id}`,
      kind: 'llm',
      title: 'Execução da Line (resumo importado)',
      subtitle: 'Histórico portável em .agents/lines/',
      badgeText: 'Histórico',
      status,
      startMs,
      endMs,
      durationMs,
      sequence: 0,
      stepId: task.stepId ?? null,
      llm: {
        modelCallId: `task-summary:${task.id}`,
        modelName: null,
        requestJson: reconstructedRequest,
        exactProviderRequest: null,
        providerRequestSteps: [],
        systemPrompt: null,
        instructionContexts: [],
        messages: requestMessages,
        tools: [],
        callSettings: null,
        providerEnvelope: null,
        promptOriginal: prompt || null,
        promptEffective: prompt || null,
        reasoningText: '',
        outputText: output,
        usage: null,
        transportCaptureLevel: 'reconstructed_from_history',
      },
      inputPreview: prompt || undefined,
      outputPreview: output || undefined,
      rawEvents: [redactPresentationValue(task, secrets)],
    },
  ];
}

function flattenNodes(nodes: DshTimelineNode[]): DshTimelineNode[] {
  const out: DshTimelineNode[] = [];
  for (const node of nodes) {
    out.push(node);
    if (node.children?.length) out.push(...flattenNodes(node.children));
  }
  return out;
}

export function buildDshInspectorTimeline({
  events,
  snapshots = [],
  responsePartBatches = [],
  records = [],
  messages = [],
  task = null,
  originalTaskInput = null,
  focusMessageId = null,
}: {
  events: LilkaTraceEventLike[];
  snapshots?: LilkaContextSnapshotLike[];
  responsePartBatches?: LilkaResponsePartBatchLike[];
  records?: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  task?: TaskLike | null;
  originalTaskInput?: string | null;
  focusMessageId?: string | null;
}): DshInspectorModel {
  const secrets = [...new Set([...collectPresentationSecrets(messages), ...collectPresentationSecrets(events)])];
  const sortedEvents = [...events].sort((a, b) => a.sequence - b.sequence);

  const snapshotById = new Map<string, LilkaContextSnapshotLike>();
  const snapshotByModelCallId = new Map<string, LilkaContextSnapshotLike>();
  const snapshotByEventId = new Map<string, LilkaContextSnapshotLike>();
  for (const snap of snapshots) {
    snapshotById.set(snap.id, snap);
    if (snap.modelCallId) snapshotByModelCallId.set(snap.modelCallId, snap);
    if (snap.requestPreparedEventId) snapshotByEventId.set(snap.requestPreparedEventId, snap);
  }

  const batchesByModelCallId = new Map<string, LilkaResponsePartBatchLike[]>();
  for (const batch of responsePartBatches) {
    const list = batchesByModelCallId.get(batch.modelCallId) ?? [];
    list.push(batch);
    batchesByModelCallId.set(batch.modelCallId, list);
  }

  const hookNodes: DshTimelineNode[] = [];
  const hookIdsByToolCall = new Map<string, string[]>();
  const standaloneNodes: DshTimelineNode[] = [];
  const orphanTools = new Map<string, DshTimelineNode>();

  const modelCalls = new Map<
    string,
    {
      node: DshTimelineNode;
      llm: DshLlmData;
      tools: Map<string, DshTimelineNode>;
      snapshotAttached: boolean;
    }
  >();

  const ensureModelCall = (callId: string, event: LilkaTraceEventLike) => {
    let entry = modelCalls.get(callId);
    if (!entry) {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      const snap =
        snapshotByModelCallId.get(callId) ??
        (typeof payload.snapshotId === 'string' ? snapshotById.get(payload.snapshotId) : undefined) ??
        snapshotByEventId.get(event.id);
      const hydrated = hydrateLlmFromSnapshot(snap, secrets);
      const modelName =
        (typeof payload.model === 'string' ? payload.model : typeof payload.modelId === 'string' ? payload.modelId : null) ?? hydrated.modelName ?? null;
      const startMs = toMs(event.occurredAt);
      const llm: DshLlmData = {
        modelCallId: callId,
        modelName,
        requestJson: hydrated.requestJson ?? null,
        exactProviderRequest: hydrated.exactProviderRequest ?? null,
        providerRequestSteps: hydrated.providerRequestSteps ?? [],
        systemPrompt: hydrated.systemPrompt ?? null,
        instructionContexts: hydrated.instructionContexts ?? [],
        messages: hydrated.messages ?? [],
        tools: hydrated.tools ?? [],
        callSettings: hydrated.callSettings ?? null,
        providerEnvelope: hydrated.providerEnvelope ?? null,
        promptOriginal: hydrated.promptOriginal ?? null,
        promptEffective: hydrated.promptEffective ?? null,
        reasoningText: '',
        outputText: '',
        usage: null,
        transportCaptureLevel: hydrated.transportCaptureLevel ?? null,
      };
      const node: DshTimelineNode = {
        id: `llm:${callId}`,
        kind: 'llm',
        title: modelName ? `Model · ${modelName}` : 'Chamada ao Modelo',
        status: 'success',
        startMs,
        endMs: startMs,
        durationMs: 0,
        sequence: event.sequence,
        stepId: event.stepId ?? snap?.stepId ?? null,
        llm,
        rawEvents: [],
      };
      entry = { node, llm, tools: new Map(), snapshotAttached: Boolean(snap) };
      modelCalls.set(callId, entry);
    }
    return entry;
  };

  // Track snapshots attached to model.request events without modelCallId so we can merge with next/nearest call
  const pendingUnlinkedSnapshots: Array<{ snap: LilkaContextSnapshotLike; occurredMs: number; event: LilkaTraceEventLike }> = [];

  for (const event of sortedEvents) {
    const timeMs = toMs(event.occurredAt);
    const type = event.type;
    const payload = (event.payload ?? {}) as Record<string, unknown>;

    if (type.startsWith('hook.')) {
      const hookData = extractHookData(event, secrets);
      const durationMs = hookData.timingMs ?? 0;
      const status: DshNodeStatus =
        hookData.outcome === 'blocked'
          ? 'blocked'
          : hookData.outcome === 'failed'
            ? 'error'
            : hookData.outcome === 'injected' || hookData.outcome === 'mutated'
              ? 'mutated'
              : 'success';
      const nodeId = `hook:${event.id}`;
      const node: DshTimelineNode = {
        id: nodeId,
        kind: 'hook',
        title: `${hookData.eventName} · ${hookData.hookName}`,
        subtitle: hookData.hookRef !== hookData.hookName ? hookData.hookRef : hookData.executor,
        badgeText: hookData.summaryBadge,
        status,
        startMs: Math.max(0, timeMs - durationMs),
        endMs: timeMs,
        durationMs,
        sequence: event.sequence,
        stepId: event.stepId ?? null,
        hook: hookData,
        rawEvents: [redactPresentationValue(event, secrets)],
      };
      hookNodes.push(node);
      if (event.toolCallId) {
        const list = hookIdsByToolCall.get(event.toolCallId) ?? [];
        list.push(nodeId);
        hookIdsByToolCall.set(event.toolCallId, list);
      }
      continue;
    }

    if (type === 'model.request' && !event.modelCallId && typeof payload.snapshotId === 'string') {
      const snap = snapshotById.get(payload.snapshotId);
      if (snap) {
        pendingUnlinkedSnapshots.push({ snap, occurredMs: timeMs, event });
        continue;
      }
    }

    if (type.startsWith('model.') || (event.modelCallId && (type.startsWith('response.') || type.startsWith('reasoning.')))) {
      const callId = event.modelCallId ?? `event-${event.id}`;
      const entry = ensureModelCall(callId, event);
      if (timeMs < entry.node.startMs) entry.node.startMs = timeMs;
      if (timeMs > entry.node.endMs) entry.node.endMs = timeMs;
      entry.node.rawEvents.push(redactPresentationValue(event, secrets));

      if (!entry.snapshotAttached) {
        const snap =
          (typeof payload.snapshotId === 'string' ? snapshotById.get(payload.snapshotId) : undefined) ??
          snapshotByEventId.get(event.id) ??
          snapshotByModelCallId.get(callId);
        if (snap) {
          Object.assign(entry.llm, hydrateLlmFromSnapshot(snap, secrets));
          entry.snapshotAttached = true;
        }
      }
      if (type.includes('error') || type.includes('fail')) entry.node.status = 'error';
      const usage = parseUsage(payload);
      if (usage) entry.llm.usage = usage;
      if (typeof payload.text === 'string' && payload.text) {
        const safeText = redactPresentationText(payload.text, secrets);
        if (type.includes('reasoning')) entry.llm.reasoningText += safeText;
        else entry.llm.outputText += safeText;
      }
      continue;
    }

    if (type.startsWith('tool.') || event.toolCallId) {
      const toolId = event.toolCallId ?? `tool-${event.id}`;
      const toolName = redactPresentationText(
        typeof payload.toolName === 'string' ? payload.toolName : typeof payload.name === 'string' ? payload.name : toolId,
        secrets,
      );
      const targetMap = event.modelCallId ? ensureModelCall(event.modelCallId, event).tools : orphanTools;
      const existing = targetMap.get(toolId);
      const isError = type.includes('error') || type.includes('fail') || type.includes('denied');
      const rawInput = payload.input !== undefined ? payload.input : payload.args;
      const rawOutput = payload.output !== undefined ? payload.output : payload.result;
      const errMsg = typeof payload.error === 'string' ? redactPresentationText(payload.error, secrets) : null;

      if (existing && existing.tool) {
        if (timeMs > existing.endMs) existing.endMs = timeMs;
        if (isError) existing.status = 'error';
        else if (existing.status === 'pending' && (rawOutput !== undefined || type.includes('result') || type.includes('completed'))) {
          existing.status = 'success';
        }
        if (existing.tool.input === undefined && rawInput !== undefined) {
          existing.tool.input = redactPresentationValue(rawInput, secrets);
        }
        if (rawOutput !== undefined) {
          existing.tool.output = redactPresentationValue(rawOutput, secrets);
        }
        if (errMsg) existing.tool.error = errMsg;
        existing.rawEvents.push(redactPresentationValue(event, secrets));
      } else {
        targetMap.set(toolId, {
          id: `tool:${toolId}:${event.sequence}`,
          kind: 'tool',
          title: toolName,
          status: isError ? 'error' : type.includes('start') || type.includes('call') ? 'pending' : 'success',
          startMs: timeMs,
          endMs: timeMs,
          durationMs: 0,
          sequence: event.sequence,
          stepId: event.stepId ?? null,
          tool: {
            toolCallId: toolId,
            toolName,
            input: rawInput !== undefined ? redactPresentationValue(rawInput, secrets) : undefined,
            output: rawOutput !== undefined ? redactPresentationValue(rawOutput, secrets) : undefined,
            error: errMsg,
            relatedHookIds: [],
          },
          rawEvents: [redactPresentationValue(event, secrets)],
        });
      }
      continue;
    }

    if (type === 'message.persisted' || type === 'message.accepted') continue;

    const isError = type.includes('error') || type.includes('fail');
    const payloadStepId = typeof payload.stepId === 'string' && payload.stepId.trim() ? payload.stepId.trim() : null;
    standaloneNodes.push({
      id: `evt:${event.id}`,
      kind: 'event',
      title: redactPresentationText(typeof payload.summary === 'string' ? `${type} · ${payload.summary}` : type, secrets),
      status: isError ? 'error' : 'success',
      startMs: timeMs,
      endMs: timeMs,
      durationMs: 0,
      sequence: event.sequence,
      stepId: event.stepId ?? payloadStepId,
      inputPreview: redactPresentationValue(payload, secrets),
      rawEvents: [redactPresentationValue(event, secrets)],
    });
  }

  // Attach any unlinked model.request snapshots (from older runs before modelCallId was linked) to the nearest LLM call
  const callList = [...modelCalls.values()].sort((a, b) => a.node.startMs - b.node.startMs);
  for (const pending of pendingUnlinkedSnapshots) {
    const candidate = callList.find((c) => !c.snapshotAttached && Math.abs(c.node.startMs - pending.occurredMs) <= 30_000);
    if (candidate) {
      Object.assign(candidate.llm, hydrateLlmFromSnapshot(pending.snap, secrets));
      if (candidate.llm.modelName && candidate.node.title === 'Chamada ao Modelo') {
        candidate.node.title = `Model · ${candidate.llm.modelName}`;
      }
      candidate.snapshotAttached = true;
      candidate.node.rawEvents.unshift(redactPresentationValue(pending.event, secrets));
    } else {
      const hydrated = hydrateLlmFromSnapshot(pending.snap, secrets);
      const llm: DshLlmData = {
        modelCallId: pending.snap.id,
        modelName: hydrated.modelName ?? null,
        requestJson: hydrated.requestJson ?? null,
        exactProviderRequest: hydrated.exactProviderRequest ?? null,
        providerRequestSteps: hydrated.providerRequestSteps ?? [],
        systemPrompt: hydrated.systemPrompt ?? null,
        instructionContexts: hydrated.instructionContexts ?? [],
        messages: hydrated.messages ?? [],
        tools: hydrated.tools ?? [],
        callSettings: hydrated.callSettings ?? null,
        providerEnvelope: hydrated.providerEnvelope ?? null,
        promptOriginal: hydrated.promptOriginal ?? null,
        promptEffective: hydrated.promptEffective ?? null,
        reasoningText: '',
        outputText: '',
        usage: null,
        transportCaptureLevel: hydrated.transportCaptureLevel ?? null,
      };
      modelCalls.set(`snap:${pending.snap.id}`, {
        node: {
          id: `llm:snap:${pending.snap.id}`,
          kind: 'llm',
          title: llm.modelName ? `Model · ${llm.modelName}` : 'Payload Enviado ao Modelo',
          status: 'success',
          startMs: pending.occurredMs,
          endMs: pending.occurredMs,
          durationMs: 0,
          sequence: pending.event.sequence,
          stepId: pending.snap.stepId ?? null,
          llm,
          rawEvents: [redactPresentationValue(pending.event, secrets)],
        },
        llm,
        tools: new Map(),
        snapshotAttached: true,
      });
    }
  }

  // Hydrate LLM calls with ResponsePartBatches & attach messageId
  for (const [modelCallId, batches] of batchesByModelCallId.entries()) {
    const entry = modelCalls.get(modelCallId);
    if (!entry) continue;
    for (const batch of batches) {
      if (batch.messageId && !entry.node.messageId) entry.node.messageId = batch.messageId;
      for (const part of batch.parts ?? []) {
        const partMs = toMs(part.occurredAt, entry.node.endMs);
        if (partMs > entry.node.endMs) entry.node.endMs = partMs;
        const p = part.payload ?? {};
        if ((part.type === 'reasoning' || part.type === 'reasoning-delta') && typeof p.text === 'string') {
          entry.llm.reasoningText += redactPresentationText(p.text, secrets);
        } else if ((part.type === 'text' || part.type === 'text-delta') && typeof p.text === 'string') {
          entry.llm.outputText += redactPresentationText(p.text, secrets);
        }
      }
    }
  }

  // Finalize durations, badges, and tool↔hook links
  const finalizeTool = (toolNode: DshTimelineNode, parentDone: boolean) => {
    toolNode.durationMs = Math.max(0, toolNode.endMs - toolNode.startMs);
    if (toolNode.status === 'pending' && parentDone) toolNode.status = 'success';
    if (toolNode.tool) {
      toolNode.tool.relatedHookIds = hookIdsByToolCall.get(toolNode.tool.toolCallId) ?? [];
      const badges: string[] = [];
      if (toolNode.tool.relatedHookIds.length > 0) {
        badges.push(`${toolNode.tool.relatedHookIds.length} hook(s)`);
      }
      const explorationChildren = buildExplorationTraceChildren(toolNode, secrets);
      if (explorationChildren.length > 0) {
        toolNode.children = [...(toolNode.children ?? []), ...explorationChildren];
        badges.push(`S1 · ${explorationChildren.length} trace`);
      }
      if (badges.length > 0) {
        toolNode.badgeText = badges.join(' · ');
      }
    }
  };

  const llmNodesByStep = new Map<string, DshTimelineNode[]>();
  const rootLlmNodes: DshTimelineNode[] = [];

  for (const entry of modelCalls.values()) {
    entry.node.durationMs = Math.max(0, entry.node.endMs - entry.node.startMs);
    const children = [...entry.tools.values()].sort((a, b) => a.startMs - b.startMs || a.sequence - b.sequence);
    for (const child of children) finalizeTool(child, entry.node.status !== 'pending');
    if (children.length > 0) entry.node.children = children;

    const partsSummary: string[] = [];
    if (entry.llm.exactProviderRequest !== null) partsSummary.push('JSON exato');
    else if (entry.llm.requestJson) partsSummary.push('JSON capturado');
    if (entry.llm.usage?.totalTokens) partsSummary.push(`${entry.llm.usage.totalTokens.toLocaleString()} tok`);
    if (children.length > 0) partsSummary.push(`${children.length} tool${children.length === 1 ? '' : 's'}`);
    entry.node.badgeText = partsSummary.join(' · ') || undefined;

    if (entry.node.stepId) {
      const list = llmNodesByStep.get(entry.node.stepId) ?? [];
      list.push(entry.node);
      llmNodesByStep.set(entry.node.stepId, list);
    } else {
      rootLlmNodes.push(entry.node);
    }
  }

  for (const toolNode of orphanTools.values()) finalizeTool(toolNode, true);

  let topNodes: DshTimelineNode[];
  if (records.length > 0) {
    const recordStepIds = new Set(records.map((record) => record.stepId));
    const stepChildrenByRecordKey = new Map<string, DshTimelineNode[]>();
    const recordKeyFor = (record: StepExecutionRecord, idx: number) => `station:${record.visitId ?? record.stepId}:${record.attempt ?? idx}`;
    const recordKeysByStep = new Map<string, Array<{ key: string; record: StepExecutionRecord; startMs: number; endMs: number }>>();
    records.forEach((record, idx) => {
      const key = recordKeyFor(record, idx);
      stepChildrenByRecordKey.set(key, []);
      const list = recordKeysByStep.get(record.stepId) ?? [];
      const startMs = toMs(record.startedAt ?? record.completedAt);
      const endMs = toMs(record.completedAt ?? record.startedAt, startMs);
      list.push({ key, record, startMs, endMs });
      recordKeysByStep.set(record.stepId, list);
    });

    const assignChildToStation = (node: DshTimelineNode): boolean => {
      if (!node.stepId || !recordStepIds.has(node.stepId)) return false;
      const candidates = recordKeysByStep.get(node.stepId) ?? [];
      const first = candidates[0];
      if (!first) return false;
      if (candidates.length === 1) {
        stepChildrenByRecordKey.get(first.key)?.push(node);
        return true;
      }
      const rawAttempt = isRecord(node.inputPreview) && typeof node.inputPreview.attempt === 'number' ? node.inputPreview.attempt : null;
      if (rawAttempt !== null) {
        const byAttempt = candidates.find((c) => (c.record.attempt ?? 1) === rawAttempt);
        if (byAttempt) {
          stepChildrenByRecordKey.get(byAttempt.key)?.push(node);
          return true;
        }
      }
      const inWindow = candidates.find((c) => c.startMs > 0 && node.startMs >= c.startMs - 5_000 && node.startMs <= Math.max(c.endMs, c.startMs) + 5_000);
      if (inWindow) {
        stepChildrenByRecordKey.get(inWindow.key)?.push(node);
        return true;
      }
      let best = first;
      let bestDist = Math.abs(node.startMs - best.startMs);
      for (const candidate of candidates.slice(1)) {
        const dist = Math.abs(node.startMs - candidate.startMs);
        if (dist < bestDist) {
          bestDist = dist;
          best = candidate;
        }
      }
      stepChildrenByRecordKey.get(best.key)?.push(node);
      return true;
    };

    const unattachedHooks: DshTimelineNode[] = [];
    for (const node of hookNodes) {
      if (!assignChildToStation(node)) unattachedHooks.push(node);
    }
    const unattachedLlms: DshTimelineNode[] = [];
    for (const list of llmNodesByStep.values()) {
      for (const node of list) {
        if (!assignChildToStation(node)) unattachedLlms.push(node);
      }
    }
    const unattachedStandalone: DshTimelineNode[] = [];
    for (const node of standaloneNodes) {
      if (!assignChildToStation(node)) unattachedStandalone.push(node);
    }

    const stationNodes: DshTimelineNode[] = records.map((record, idx) => {
      const key = recordKeyFor(record, idx);
      const children = (stepChildrenByRecordKey.get(key) ?? []).sort((a, b) => a.sequence - b.sequence || a.startMs - b.startMs);
      const recordStartMs = toMs(record.startedAt ?? record.completedAt);
      const recordEndMs = toMs(record.completedAt ?? record.startedAt, recordStartMs);
      const childStarts = children.map((child) => child.startMs).filter((ms) => ms > 0);
      const childEnds = children.map((child) => child.endMs).filter((ms) => ms > 0);
      // Anchor station span to actual trace children when present so station bars never precede or
      // clip their own step.started / LLM / tool / step.completed events due to stale record timestamps.
      const startMs = childStarts.length > 0 ? Math.min(...childStarts) : recordStartMs;
      const endMs = childEnds.length > 0 ? Math.max(...childEnds, startMs) : Math.max(recordEndMs, startMs);
      const childSequences = children.map((child) => child.sequence).filter((seq) => seq > 0);
      const sequence = childSequences.length > 0 ? Math.min(...childSequences) : idx;
      const label = record.agentName ? `${record.stepName} (${record.agentName})` : record.stepName;
      return {
        id: key,
        kind: 'station',
        title: (record.attempt ?? 1) > 1 ? `${label} · Retorno #${record.attempt}` : label,
        status: record.status === 'failed' ? 'error' : record.status === 'running' ? 'pending' : 'success',
        startMs,
        endMs,
        durationMs: Math.max(0, endMs - startMs),
        sequence,
        stepId: record.stepId,
        inputPreview: record.input ? redactPresentationText(record.input, secrets) : undefined,
        outputPreview: record.output ? redactPresentationText(record.output, secrets) : undefined,
        rawEvents: [redactPresentationValue(record, secrets)],
        children: children.length > 0 ? children : undefined,
      };
    });
    topNodes = [...stationNodes, ...unattachedHooks, ...rootLlmNodes, ...unattachedLlms, ...orphanTools.values(), ...unattachedStandalone].sort(
      (a, b) => a.startMs - b.startMs || a.sequence - b.sequence,
    );
  } else {
    const ungroupedLlm = [...llmNodesByStep.values()].flat();
    topNodes = [...hookNodes, ...rootLlmNodes, ...ungroupedLlm, ...orphanTools.values(), ...standaloneNodes].sort(
      (a, b) => a.startMs - b.startMs || a.sequence - b.sequence,
    );
    if (topNodes.length === 0 && messages.length > 0) {
      topNodes = synthesizeTimelineFromMessages(messages, secrets);
    }
    if (topNodes.length === 0 && task) {
      topNodes = synthesizeTimelineFromTaskSummary(task, originalTaskInput, secrets);
    }
  }

  const allFlat = flattenNodes(topNodes);
  const validStarts = allFlat.map((n) => n.startMs).filter((ms) => ms > 0);
  const validEnds = allFlat.map((n) => n.endMs).filter((ms) => ms > 0);
  const minStartMs = validStarts.length > 0 ? Math.min(...validStarts) : 0;
  const maxEndMs = validEnds.length > 0 ? Math.max(...validEnds) : minStartMs;

  const stats = {
    totalNodes: allFlat.length,
    hookCount: allFlat.filter((n) => n.kind === 'hook').length,
    mutatedHookCount: allFlat.filter((n) => n.kind === 'hook' && (n.status === 'mutated' || n.status === 'blocked')).length,
    llmCount: allFlat.filter((n) => n.kind === 'llm').length,
    toolCount: allFlat.filter((n) => n.kind === 'tool').length,
    errorCount: allFlat.filter((n) => n.status === 'error' || n.status === 'blocked').length,
    totalTokens: allFlat.reduce((sum, n) => sum + (n.llm?.usage?.totalTokens ?? 0), 0),
    totalCostUsd: allFlat.reduce((sum, n) => sum + (n.llm?.usage?.costUsd ?? 0), 0),
  };

  let initialSelectedId: string | null = null;
  if (focusMessageId) {
    initialSelectedId = allFlat.find((n) => n.messageId === focusMessageId)?.id ?? null;
  }
  if (!initialSelectedId) {
    initialSelectedId =
      allFlat.find((n) => n.kind === 'llm' && Boolean(n.llm?.requestJson))?.id ??
      allFlat.find((n) => n.kind === 'hook' && (n.status === 'mutated' || n.status === 'blocked'))?.id ??
      allFlat[0]?.id ??
      null;
  }

  return {
    nodes: topNodes,
    minStartMs,
    maxEndMs,
    totalDurationMs: Math.max(0, maxEndMs - minStartMs),
    stats,
    initialSelectedId,
  };
}
