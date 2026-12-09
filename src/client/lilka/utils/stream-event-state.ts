import { t as uiText } from '@/client/lilka/i18n';
import { createInlineReasoningParser } from '@/client/lilka/utils/reasoningText';
import { hasMeaningfulToolPayload, mergeToolCallInput, serializeToolPayload } from '@/client/lilka/utils/tool-payload';
import { type ActionSurfaceActivity, parseActionSurfaceActivity } from './action-surface-activity';
import { applyCodeModePart } from './code-mode-parts';
import { type CognitiveOperationActivity, parseCognitiveOperationActivity } from './cognitive-operation-activity';
import { inferToolOutputStatus } from './infer-tool-output-status';

export interface StreamUiCodeModeCall {
  id: string;
  name: string;
  input: string;
  out?: string;
  status: 'running' | 'done' | 'error';
  startedAt?: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface StreamUiToolCall {
  startedAt?: string;
  completedAt?: string;
  status?: 'running' | 'done' | 'error' | 'denied';
  id?: string;
  name: string;
  input: string;
  out?: string;
  rawInput?: unknown;
  rawOutput?: unknown;
  agentName?: string | null;
  stepName?: string | null;
  acpKind?: string | null;
  /** Nested tool calls made by code mode inside this call. */
  children?: StreamUiCodeModeCall[];
  /** Console output captured from code mode. */
  logs?: string[];
}

export interface StreamUiCompactionActivity {
  id: string;
  kind: 'context-compaction';
  status: 'running' | 'done' | 'error';
  scope: 'preflight' | 'mid-generation';
  iteration: number;
  estimatedInputTokens?: number;
  safeInputTokens?: number;
  summary?: string;
  fallbackUsed?: boolean;
  error?: string;
}
export type StreamUiActivity = StreamUiCompactionActivity | CognitiveOperationActivity | ActionSurfaceActivity;

export interface StreamUiSubagentDialogueEntry {
  questionId: string;
  question: string;
  context?: string;
  answer?: string;
  status: 'pending' | 'answered';
}

export interface StreamUiSubagentToolCall {
  name: string;
  input?: unknown;
}

export interface StreamUiSubagent {
  id: string;
  depth: number;
  role: string;
  text: string;
  status: 'running' | 'done' | 'error';
  toolCalls: StreamUiSubagentToolCall[];
  dialogue: StreamUiSubagentDialogueEntry[];
}

export type StreamUiPart =
  | { type: 'text'; text: string; agentName?: string | null; stepName?: string | null }
  | { type: 'reasoning'; text: string; isActive?: boolean; agentName?: string | null; stepName?: string | null }
  | { type: 'tool-call'; toolCall: StreamUiToolCall; agentName?: string | null; stepName?: string | null }
  | { type: 'activity'; activity: StreamUiActivity; agentName?: string | null; stepName?: string | null }
  | { type: 'a2ui'; messages: Record<string, unknown>[]; errors: string[] };

export interface StreamUiState {
  presentationDeferred?: boolean;
  text: string;
  rawText: string;
  reasoning: string;
  completedReasoning: string;
  isReasoning: boolean;
  toolCalls: StreamUiToolCall[];
  toolCallById: Map<string, StreamUiToolCall>;
  toolCallByName: Map<string, StreamUiToolCall>;
  /** Nested code-mode events that arrived before their parent tool call. */
  pendingCodeMode: Map<string, Array<Record<string, unknown>>>;
  parts: StreamUiPart[];
  currentTextPart: (StreamUiPart & { type: 'text' }) | null;
  currentReasoningPart: (StreamUiPart & { type: 'reasoning' }) | null;
  currentAgentName: string | null;
  currentStepName: string | null;
  /** Live subagent streams (keyed by subagentId) for the subagent dialogue panel. */
  subagents: Map<string, StreamUiSubagent>;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    cachedInputTokens?: number;
    reasoningTokens?: number;
    costUsd?: number;
    costStatus?: 'local' | 'calculated' | 'unavailable';
    contextWindow?: number;
  } | null;
}

export type ParsedStreamUiEvent =
  | { type: 'text-delta'; text: string; rawEvent: Record<string, unknown> }
  | { type: 'reasoning-start'; rawEvent: Record<string, unknown> }
  | { type: 'reasoning-delta'; text: string; rawEvent: Record<string, unknown> }
  | { type: 'reasoning-end'; rawEvent: Record<string, unknown> }
  | { type: 'tool-call'; rawEvent: Record<string, unknown> }
  | { type: 'tool-result'; rawEvent: Record<string, unknown> }
  | { type: 'step-start'; rawEvent: Record<string, unknown> }
  | { type: 'context-compaction'; rawEvent: Record<string, unknown> }
  | { type: 'action-surface'; activity: ActionSurfaceActivity; rawEvent: Record<string, unknown> }
  | { type: 'cognitive-operation'; activity: CognitiveOperationActivity; rawEvent: Record<string, unknown> }
  | { type: 'subagent'; rawEvent: Record<string, unknown> }
  | { type: 'code-mode'; rawEvent: Record<string, unknown> }
  | { type: 'finish'; usage?: StreamUiState['usage']; rawEvent: Record<string, unknown> }
  | { type: 'a2ui-message'; message: Record<string, unknown>; rawEvent: Record<string, unknown> }
  | { type: 'a2ui-error'; code: string; rawEvent: Record<string, unknown> }
  | { type: 'error'; message: string; rawEvent: Record<string, unknown> };

export function createStreamUiState(): StreamUiState {
  return {
    text: '',
    rawText: '',
    reasoning: '',
    completedReasoning: '',
    isReasoning: false,
    toolCalls: [],
    toolCallById: new Map(),
    toolCallByName: new Map(),
    pendingCodeMode: new Map(),
    parts: [],
    currentTextPart: null,
    currentReasoningPart: null,
    currentAgentName: null,
    currentStepName: null,
    subagents: new Map(),
    usage: null,
  };
}

export function parseStreamUiEvent(rawEvent: unknown): ParsedStreamUiEvent | null {
  if (!rawEvent || typeof rawEvent !== 'object') return null;
  const event = rawEvent as Record<string, unknown>;
  const type = typeof event.type === 'string' ? event.type : null;

  if ((type === 'advisor-start' || type === 'advisor-done' || type === 'advisor-error') && typeof event.advisorSessionId === 'string') {
    const toolCallId = `advisor:${event.advisorSessionId}`;
    if (type === 'advisor-start')
      return {
        type: 'tool-call',
        rawEvent: {
          type: 'tool-call',
          toolCallId,
          toolName: `${uiText(event.control === 'transfer' ? 'agents.advisor.transfer' : 'agents.advisor.consult')}: ${typeof event.advisorName === 'string' ? event.advisorName : (event.advisorId ?? '')}`,
          agentName: typeof event.advisorName === 'string' ? event.advisorName : null,
          args: {
            callerAgentId: event.callerAgentId,
            recipientAgentId: event.advisorId,
            input: event.input,
            sharedContext: event.sharedContext,
            contextPolicy: event.contextPolicy,
            control: event.control ?? 'consult',
            depth: event.depth,
          },
        },
      };
    return {
      type: 'tool-result',
      rawEvent: {
        type: 'tool-result',
        toolCallId,
        result:
          type === 'advisor-error'
            ? { error: event.error }
            : { result: event.result, control: event.control ?? 'consult', controlOwnerId: event.controlOwnerId },
      },
    };
  }
  if (type === 'text-delta') {
    const text = getTextDelta(event);
    return text ? { type, text, rawEvent: event } : null;
  }
  if (type === 'reasoning-start') return { type, rawEvent: event };
  if (type === 'reasoning-delta' || type === 'reasoning') return { type: 'reasoning-delta', text: getTextDelta(event), rawEvent: event };
  if (type === 'reasoning-end') return { type, rawEvent: event };
  if (type === 'tool-call') return { type, rawEvent: event };
  if (type === 'tool-result' || type === 'tool-error' || type === 'tool-output-available' || type === 'tool-output-error' || type === 'tool-output-denied') {
    return { type: 'tool-result', rawEvent: event };
  }
  if (type === 'step-start') return { type, rawEvent: event };
  if (type === 'action-surface') {
    const activity = parseActionSurfaceActivity(event);
    return activity ? { type, activity, rawEvent: event } : null;
  }
  if (type === 'cognitive-operation') {
    const activity = parseCognitiveOperationActivity(event);
    return activity ? { type, activity, rawEvent: event } : null;
  }
  if (type === 'context-compaction-started' || type === 'context-compaction-completed' || type === 'context-compaction-failed') {
    return { type: 'context-compaction', rawEvent: event };
  }
  if (typeof type === 'string' && type.startsWith('subagent-')) {
    return { type: 'subagent', rawEvent: event };
  }
  if (typeof type === 'string' && type.startsWith('code-mode-')) {
    return { type: 'code-mode', rawEvent: event };
  }
  if (type === 'finish') return { type, usage: event.totalUsage as StreamUiState['usage'], rawEvent: event };
  if (type === 'a2ui-message' && event.message && typeof event.message === 'object') {
    return { type: 'a2ui-message', message: event.message as Record<string, unknown>, rawEvent: event };
  }
  if (type === 'a2ui-error' && typeof event.code === 'string') {
    return { type: 'a2ui-error', code: event.code, rawEvent: event };
  }
  if (type === 'error') return { type, message: extractStreamEventErrorMessage(event.error ?? event), rawEvent: event };
  return null;
}

function appendA2uiMessage(state: StreamUiState, message: Record<string, unknown>): void {
  const last = state.parts.at(-1);
  if (last?.type === 'a2ui') {
    last.messages.push(message);
  } else {
    state.parts.push({ type: 'a2ui', messages: [message], errors: [] });
  }
  state.currentTextPart = null;
}

function appendA2uiError(state: StreamUiState, code: string): void {
  const last = state.parts.at(-1);
  if (last?.type === 'a2ui') {
    last.errors.push(code);
  } else {
    state.parts.push({ type: 'a2ui', messages: [], errors: [code] });
  }
}

const textParsers = new WeakMap<StreamUiState, ReturnType<typeof createInlineReasoningParser>>();
/** Drop presentation payload only; durable journal and execution state belong to the server. */
export function resetStreamUiState(state: StreamUiState): void {
  textParsers.delete(state);
  Object.assign(state, createStreamUiState());
  delete state.presentationDeferred;
}

export function deferStreamUiPresentation(state: StreamUiState, notice: string): void {
  textParsers.delete(state);
  const usage = state.usage;
  Object.assign(state, createStreamUiState(), { presentationDeferred: true, usage, text: notice, parts: [{ type: 'text', text: notice }] });
}

export function reduceStreamTextDelta(state: StreamUiState, text: string, rawEvent?: Record<string, unknown>): StreamUiState {
  if (!text) return state;
  let parser = textParsers.get(state);
  if (!parser) {
    parser = createInlineReasoningParser();
    if (state.rawText) parser.append(state.rawText);
    textParsers.set(state, parser);
  }
  state.rawText += text;
  const update = parser.append(text);
  let retract = update.retract;
  // A tag split across events may replace a previously visible partial prefix.
  for (let index = state.parts.length - 1; index >= 0 && retract > 0; index--) {
    const part = state.parts[index];
    if (part.type !== 'text') continue;
    const count = Math.min(retract, part.text.length);
    part.text = part.text.slice(0, part.text.length - count);
    retract -= count;
  }
  state.text = update.text;
  appendTextPart(state, update.append, getPartAgentName(rawEvent) ?? state.currentAgentName, getPartStepName(rawEvent) ?? state.currentStepName);
  return state;
}

export function reduceStreamEventState(state: StreamUiState, rawEvent: unknown): StreamUiState {
  const parsed = parseStreamUiEvent(rawEvent);
  if (!parsed || parsed.type === 'error') return state;
  return reduceParsedStreamUiEvent(state, parsed);
}

export function reduceParsedStreamUiEvent(state: StreamUiState, parsed: Exclude<ParsedStreamUiEvent, { type: 'error' }>): StreamUiState {
  const event = parsed.rawEvent;

  if (parsed.type === 'text-delta') return reduceStreamTextDelta(state, parsed.text, event);

  if (parsed.type === 'a2ui-message') {
    appendA2uiMessage(state, parsed.message);
    return state;
  }

  if (parsed.type === 'a2ui-error') {
    appendA2uiError(state, parsed.code);
    return state;
  }

  if (parsed.type === 'reasoning-start') {
    closeReasoningPart(state);
    state.isReasoning = true;
    state.currentTextPart = null;
    state.currentReasoningPart = {
      type: 'reasoning',
      text: '',
      isActive: true,
      agentName: getPartAgentName(event) ?? state.currentAgentName,
      stepName: getPartStepName(event) ?? state.currentStepName,
    };
    state.parts.push(state.currentReasoningPart);
    return state;
  }

  if (parsed.type === 'reasoning-delta') {
    appendReasoningPart(state, parsed.text, getPartAgentName(event) ?? state.currentAgentName, getPartStepName(event) ?? state.currentStepName);
    return state;
  }

  if (parsed.type === 'reasoning-end') {
    closeReasoningPart(state);
    return state;
  }

  if (parsed.type === 'cognitive-operation' || parsed.type === 'action-surface') {
    if (state.parts.some((part) => part.type === 'activity' && part.activity.kind === parsed.activity.kind && part.activity.id === parsed.activity.id))
      return state;
    state.parts.push({
      type: 'activity',
      activity: parsed.activity,
      agentName: getPartAgentName(event) ?? state.currentAgentName,
      stepName: getPartStepName(event) ?? state.currentStepName,
    });
    closeReasoningPart(state);
    state.currentTextPart = null;
    return state;
  }

  if (parsed.type === 'finish') {
    state.usage = parsed.usage;
    return state;
  }

  if (parsed.type === 'tool-call') {
    const agentName = getPartAgentName(event) ?? state.currentAgentName;
    const stepName = getPartStepName(event) ?? state.currentStepName;
    const id = getToolCallId(event);
    const name = getToolName(event, id);
    const existing = findToolCall(state, id, name, false);
    const rawInput = event.input ?? event.args ?? event.rawInput ?? '';
    const toolCall: StreamUiToolCall = {
      id,
      name,
      input: event.inputReplaced === true ? serializeToolPayload(rawInput) : mergeToolCallInput(existing?.input ?? '', rawInput),
      startedAt: existing?.startedAt ?? (typeof event.occurredAt === 'string' ? event.occurredAt : undefined),
      status: existing?.status ?? 'running',
      rawInput: hasMeaningfulToolPayload(serializeToolPayload(rawInput)) ? rawInput : (existing?.rawInput ?? rawInput),
      agentName,
      stepName,
      acpKind: typeof event.acpKind === 'string' ? event.acpKind : existing?.acpKind,
    };
    const rendered = existing ?? toolCall;
    if (existing) {
      existing.startedAt ??= toolCall.startedAt;
      existing.name = name;
      existing.input = toolCall.input || existing.input;
      existing.rawInput = toolCall.rawInput ?? existing.rawInput;
      existing.acpKind = toolCall.acpKind ?? existing.acpKind;
      existing.agentName = agentName;
      existing.stepName = stepName;
    } else {
      state.toolCalls.push(toolCall);
      if (id) {
        state.toolCallById.set(id, toolCall);
        flushPendingCodeMode(state, id, toolCall);
      }
      state.toolCallByName.set(name, toolCall);
    }
    upsertToolCallPart(state, rendered, agentName, stepName);
    state.currentTextPart = null;
    return state;
  }

  if (parsed.type === 'tool-result') {
    const id = getToolCallId(event);
    const name = getToolName(event, id);
    const rawOutput = getToolResultOutput(event);
    const output = serializePayload(rawOutput);
    const match = findToolCall(state, id, name, true);
    if (match) {
      match.out = output;
      match.rawOutput = rawOutput;
      match.completedAt = typeof event.occurredAt === 'string' ? event.occurredAt : undefined;
      match.status = event.type === 'tool-output-denied' ? 'denied' : (inferToolOutputStatus(output) ?? 'done');
    } else {
      const orphan: StreamUiToolCall = { id, name, input: '', out: output, rawOutput, agentName: state.currentAgentName, stepName: state.currentStepName };
      state.toolCalls.push(orphan);
      if (id) state.toolCallById.set(id, orphan);
      state.toolCallByName.set(name, orphan);
    }
    upsertToolCallPart(state, match ?? state.toolCalls[state.toolCalls.length - 1], state.currentAgentName, state.currentStepName);
    return state;
  }

  if (parsed.type === 'context-compaction') {
    const id = typeof event.activityId === 'string' ? event.activityId : `context-compaction-${event.iteration ?? 1}`;
    const status = event.type === 'context-compaction-started' ? 'running' : event.type === 'context-compaction-completed' ? 'done' : 'error';
    const activity: StreamUiActivity = {
      id,
      kind: 'context-compaction',
      status,
      scope: event.scope === 'mid-generation' ? 'mid-generation' : 'preflight',
      iteration: typeof event.iteration === 'number' ? event.iteration : 1,
      estimatedInputTokens: typeof event.estimatedInputTokens === 'number' ? event.estimatedInputTokens : undefined,
      safeInputTokens: typeof event.safeInputTokens === 'number' ? event.safeInputTokens : undefined,
      summary: typeof event.summary === 'string' ? event.summary : undefined,
      fallbackUsed: event.fallbackUsed === true,
      error: typeof event.error === 'string' ? event.error : undefined,
    };
    const existing = state.parts.find((part): part is StreamUiPart & { type: 'activity' } => part.type === 'activity' && part.activity.id === id);
    if (existing) existing.activity = activity;
    else state.parts.push({ type: 'activity', activity });
    closeReasoningPart(state);
    state.currentTextPart = null;
    return state;
  }

  if (parsed.type === 'step-start') {
    state.currentAgentName = getPartAgentName(event) ?? getPartStepName(event) ?? null;
    state.currentStepName = getPartStepName(event) ?? null;
  }

  if (parsed.type === 'subagent') {
    reduceSubagentEvent(state, event);
    return state;
  }

  if (parsed.type === 'code-mode') {
    applyCodeModeEvent(state, event);
    return state;
  }

  return state;
}

function reduceSubagentEvent(state: StreamUiState, event: Record<string, unknown>): void {
  const type = typeof event.type === 'string' ? event.type : '';
  const subagentId = typeof event.subagentId === 'string' ? event.subagentId : '';
  if (!subagentId) return;

  if (type === 'subagent-start') {
    state.subagents.set(subagentId, {
      id: subagentId,
      depth: typeof event.depth === 'number' ? event.depth : 0,
      role: typeof event.role === 'string' && event.role ? event.role : 'Subagent',
      text: '',
      status: 'running',
      toolCalls: [],
      dialogue: [],
    });
    return;
  }

  const existing = state.subagents.get(subagentId);
  if (!existing) return;

  switch (type) {
    case 'subagent-text-delta':
      if (typeof event.text === 'string') existing.text += event.text;
      break;
    case 'subagent-tool-call':
      if (typeof event.toolName === 'string' && event.toolName !== 'ask_parent') {
        existing.toolCalls.push({ name: event.toolName, input: event.args });
      }
      break;
    case 'subagent-question': {
      const questionId = typeof event.questionId === 'string' ? event.questionId : '';
      if (!questionId) break;
      existing.dialogue.push({
        questionId,
        question: typeof event.question === 'string' ? event.question : '',
        context: typeof event.context === 'string' ? event.context : undefined,
        status: 'pending',
      });
      break;
    }
    case 'subagent-answer': {
      const questionId = typeof event.questionId === 'string' ? event.questionId : '';
      const answer = typeof event.answer === 'string' ? event.answer : '';
      const entry = existing.dialogue.find((d) => d.questionId === questionId);
      if (entry) {
        entry.answer = answer;
        entry.status = 'answered';
      } else if (questionId) {
        existing.dialogue.push({ questionId, question: '', answer, status: 'answered' });
      }
      break;
    }
    case 'subagent-done':
      existing.status = 'done';
      if (typeof event.result === 'string' && event.result) existing.text = event.result;
      break;
    case 'subagent-error':
      existing.status = 'error';
      if (typeof event.error === 'string' && event.error) existing.text = event.error;
      break;
  }
}

export function getTextDelta(event: Record<string, unknown>): string {
  return typeof event.text === 'string'
    ? event.text
    : typeof event.textDelta === 'string'
      ? event.textDelta
      : typeof event.delta === 'string'
        ? event.delta
        : '';
}

export function serializePayload(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function getPartAgentName(part: Record<string, unknown> | undefined): string | null {
  return typeof part?.agentName === 'string' ? part.agentName : null;
}

export function getPartStepName(part: Record<string, unknown> | undefined): string | null {
  return typeof part?.stepName === 'string' ? part.stepName : null;
}

export function getToolCallId(part: Record<string, unknown>): string | undefined {
  return typeof part.toolCallId === 'string' ? part.toolCallId : typeof part.id === 'string' ? part.id : undefined;
}

function getToolName(part: Record<string, unknown>, id: string | undefined): string {
  if (typeof part.toolName === 'string') return part.toolName;
  if (typeof part.name === 'string') return part.name;
  return id ?? 'tool';
}

function getToolResultOutput(event: Record<string, unknown>): unknown {
  if (event.type === 'tool-output-denied') return { error: 'Tool output denied' };
  if (event.type === 'tool-error') return { error: event.error ?? event.output ?? 'Tool execution failed' };
  if (event.type === 'tool-output-error') return { error: event.errorText ?? event.error ?? event.output ?? 'Tool output failed' };
  return event.output ?? event.result ?? '';
}

function appendTextPart(state: StreamUiState, text: string, agentName: string | null | undefined, stepName: string | null | undefined): void {
  if (!text) return;
  closeReasoningPart(state);
  if (state.currentTextPart && state.currentTextPart.agentName === agentName && state.currentTextPart.stepName === stepName) {
    state.currentTextPart.text += text;
    return;
  }
  state.currentTextPart = { type: 'text', text, agentName, stepName };
  state.currentReasoningPart = null;
  state.parts.push(state.currentTextPart);
}

function appendReasoningPart(state: StreamUiState, text: string, agentName: string | null | undefined, stepName: string | null | undefined): void {
  if (!state.currentReasoningPart || state.currentReasoningPart.agentName !== agentName || state.currentReasoningPart.stepName !== stepName) {
    closeReasoningPart(state);
    state.isReasoning = true;
    state.currentReasoningPart = { type: 'reasoning', text: '', isActive: true, agentName, stepName };
    state.currentTextPart = null;
    state.parts.push(state.currentReasoningPart);
  }
  const delta = text;
  if (!delta) return;
  state.isReasoning = true;
  const merged = state.currentReasoningPart.text + delta;
  if (!merged || merged === state.currentReasoningPart.text) return;
  state.currentReasoningPart.text = merged;
  state.reasoning = state.completedReasoning + merged;
}

function closeReasoningPart(state: StreamUiState): void {
  state.isReasoning = false;
  if (!state.currentReasoningPart) return;
  state.currentReasoningPart.isActive = false;
  if (state.currentReasoningPart.text) state.completedReasoning += state.currentReasoningPart.text;
  state.currentReasoningPart = null;
}

function findToolCall(state: StreamUiState, id: string | undefined, name: string, _includeCompleted: boolean): StreamUiToolCall | undefined {
  if (id) return state.toolCallById.get(id);
  return state.toolCallByName.get(name);
}

function upsertToolCallPart(state: StreamUiState, toolCall: StreamUiToolCall, agentName: string | null | undefined, stepName: string | null | undefined): void {
  closeReasoningPart(state);
  for (let i = state.parts.length - 1; i >= 0; i--) {
    const messagePart = state.parts[i];
    if (messagePart.type === 'tool-call' && (toolCall.id ? messagePart.toolCall.id === toolCall.id : messagePart.toolCall.name === toolCall.name)) {
      messagePart.toolCall = toolCall;
      messagePart.agentName = agentName;
      messagePart.stepName = stepName;
      return;
    }
  }
  state.parts.push({ type: 'tool-call', toolCall, agentName, stepName });
}

function applyCodeModeEvent(state: StreamUiState, event: Record<string, unknown>): void {
  const parentId = typeof event.parentToolCallId === 'string' ? event.parentToolCallId : undefined;
  if (!parentId) return;
  const parent = state.toolCallById.get(parentId);
  if (!parent) {
    const queued = state.pendingCodeMode.get(parentId) ?? [];
    queued.push(event);
    state.pendingCodeMode.set(parentId, queued);
    return;
  }
  applyCodeModeToCall(parent, event);
}

function flushPendingCodeMode(state: StreamUiState, parentId: string, parent: StreamUiToolCall): void {
  const queued = state.pendingCodeMode.get(parentId);
  if (!queued) return;
  state.pendingCodeMode.delete(parentId);
  for (const event of queued) applyCodeModeToCall(parent, event);
}

function applyCodeModeToCall(parent: StreamUiToolCall, event: Record<string, unknown>): void {
  applyCodeModePart(parent, event);
}

function extractStreamEventErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const e = error as { message?: string; error?: string; data?: { error?: { message?: string } }; shape?: { message?: string } };
    return e.shape?.message || e.data?.error?.message || e.message || e.error || uiText('hooks.generation.error.6eef24');
  }
  return uiText('hooks.generation.error.6eef24');
}
