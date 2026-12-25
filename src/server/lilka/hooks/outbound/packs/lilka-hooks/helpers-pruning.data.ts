export const LILKA_HOOKS_PRUNING_HELPER = `import type {
  DotAgentsContext,
  DotAgentsHistoryPruneCandidate,
  DotAgentsHistoryPruneMetadata,
  DotAgentsHistoryPruneOperation,
  DotAgentsHistoryPruneResult,
} from '@dotagents/sdk';

const HIGH_WATERMARK_RATIO = 0.58;
const LOW_WATERMARK_RATIO = 0.38;
const EMERGENCY_UTILIZATION_RATIO = 0.88;
const MIN_PRUNE_HYSTERESIS_TOKENS = 12_000;
const PROTECTED_RECENT_TURNS = 2;
const PROTECTED_MID_TURN_RECENT_ITEMS = 4;
const MIN_MASKABLE_TOOL_RESULT_CHARS = 600;
const MAX_ERROR_TOOL_INPUT_CHARS = 2_000;
const MAX_S1_CANDIDATES_PER_PASS = 16;
const MAX_S1_BATCHES_PER_PASS = 4;
const MAX_KEPT_SESSIONS = 512;
const MAX_KEPT_CALL_IDS_PER_SESSION = 256;

const FILE_READ_TOOL_NAMES = new Set(['read_file', 'file_read', 'file_read_range', 'view_file', 'cat']);

const ERROR_REPEAT_WINDOW = new Map<string, { count: number; lastAt: number }>();
const MAX_ERROR_REPEAT_KEYS = 512;
const KEPT_CANDIDATES_BY_SESSION = new Map<string, Set<string>>();

export function resetPruneKeepTrackerForSession(sessionKey: string): void {
  KEPT_CANDIDATES_BY_SESSION.delete(sessionKey);
}

function getKeptCandidateSet(sessionKey: string): Set<string> {
  let set = KEPT_CANDIDATES_BY_SESSION.get(sessionKey);
  if (!set) {
    if (KEPT_CANDIDATES_BY_SESSION.size >= MAX_KEPT_SESSIONS) {
      const oldest = KEPT_CANDIDATES_BY_SESSION.keys().next().value;
      if (oldest !== undefined) KEPT_CANDIDATES_BY_SESSION.delete(oldest);
    }
    set = new Set<string>();
    KEPT_CANDIDATES_BY_SESSION.set(sessionKey, set);
  }
  return set;
}

function recordKeptCandidate(sessionKey: string, toolCallId: string): void {
  const set = getKeptCandidateSet(sessionKey);
  if (set.size >= MAX_KEPT_CALL_IDS_PER_SESSION) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(toolCallId);
}

export const TOOL_ERROR_TRIAGE_OPTIONS = [
  { id: 'transient_retry', description: 'Temporary network, timeout, rate limit, or lock error that may succeed on a single retry.' },
  { id: 'arg_fixable', description: 'Invalid path, missing parameter, wrong syntax, or schema mismatch that the agent can fix directly.' },
  { id: 'missing_prerequisite', description: 'Missing file, dependency, auth token, or build step that must be resolved before calling again.' },
  { id: 'loop_detected', description: 'Repeating an already failed approach without new information; strategy must change.' },
  { id: 'hard_blocker', description: 'Permission denied, unsupported capability, or policy block that cannot be fixed by retrying.' },
] as const;

export type ToolErrorTriageCategory = (typeof TOOL_ERROR_TRIAGE_OPTIONS)[number]['id'];

export function resetToolErrorTrackerForSession(sessionKey: string): void {
  const prefix = sessionKey + ':';
  for (const key of ERROR_REPEAT_WINDOW.keys()) {
    if (key.startsWith(prefix)) ERROR_REPEAT_WINDOW.delete(key);
  }
}

function normalizeErrorSignature(toolName: string, message: string): string {
  const compact = message
    .toLowerCase()
    .replace(/\\d+/g, '#')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return toolName + ':' + compact;
}

export function recordToolErrorOccurrence(sessionKey: string, toolName: string, message: string): number {
  const signature = sessionKey + ':' + normalizeErrorSignature(toolName, message);
  const existing = ERROR_REPEAT_WINDOW.get(signature);
  const nextCount = (existing?.count ?? 0) + 1;
  if (ERROR_REPEAT_WINDOW.size >= MAX_ERROR_REPEAT_KEYS) {
    const oldest = ERROR_REPEAT_WINDOW.keys().next().value;
    if (oldest) ERROR_REPEAT_WINDOW.delete(oldest);
  }
  ERROR_REPEAT_WINDOW.set(signature, { count: nextCount, lastAt: Date.now() });
  return nextCount;
}

export function extractErrorEvidence(rawOutput: unknown, errorMessage: string): {
  combinedText: string;
  exitCode?: number;
  tailLines: string;
} {
  const record = rawOutput && typeof rawOutput === 'object' && !Array.isArray(rawOutput) ? (rawOutput as Record<string, unknown>) : null;
  const exitCode = typeof record?.exitCode === 'number' ? record.exitCode : undefined;
  const serializedOutput =
    typeof rawOutput === 'string'
      ? rawOutput
      : rawOutput !== undefined
        ? JSON.stringify(rawOutput)
        : '';
  const combinedText = serializedOutput.length > errorMessage.length ? serializedOutput : errorMessage;
  const lines = combinedText.split(/\\r?\\n/).filter((line) => line.trim().length > 0);
  const tailLines = lines.slice(-12).join('\\n').slice(-1_200);
  return { combinedText, exitCode, tailLines };
}

export function deterministicErrorCategory(message: string, repeatCount: number): ToolErrorTriageCategory {
  if (repeatCount >= 3) return 'loop_detected';
  const lower = message.toLowerCase();
  if (/timeout|timed out|econnreset|etimedout|rate limit|429|503|temporarily unavailable|busy|ebusy/.test(lower)) {
    return 'transient_retry';
  }
  if (/permission denied|eacces|eperm|blocked by|forbidden|403|unauthorized|401|not allowed/.test(lower)) {
    return 'hard_blocker';
  }
  if (/enoent|not found|does not exist|cannot find module|missing dependency|command not found/.test(lower)) {
    return 'missing_prerequisite';
  }
  return 'arg_fixable';
}

export function guidanceForErrorCategory(category: ToolErrorTriageCategory, toolName: string, repeatCount: number): string {
  if (category === 'loop_detected') {
    return 'Loop detected (' + repeatCount + ' repeated failures on ' + toolName + '). Stop retrying the same call and change approach or inspect the prerequisite first.';
  }
  if (category === 'transient_retry') {
    return 'Transient failure on ' + toolName + '. Retry once with backoff or verify service availability before continuing.';
  }
  if (category === 'missing_prerequisite') {
    return 'Missing prerequisite for ' + toolName + '. Verify file paths, dependencies, or environment setup before re-running.';
  }
  if (category === 'hard_blocker') {
    return 'Hard blocker on ' + toolName + '. Do not retry blindly; respect permission or policy constraints and report or choose an allowed alternative.';
  }
  return 'Inspect arguments or syntax passed to ' + toolName + ' and correct the failing parameter before retrying.';
}

export async function buildToolErrorTriageOutput(input: {
  sessionKey: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  toolOutput?: unknown;
  error?: { code?: string; message: string };
  ctx: DotAgentsContext<Record<string, unknown>>;
}): Promise<Record<string, unknown>> {
  const primaryMessage = input.error?.message?.trim() || 'Tool execution failed';
  const errorCode = input.error?.code;
  const repeatCount = recordToolErrorOccurrence(input.sessionKey, input.toolName, primaryMessage);
  const evidence = extractErrorEvidence(input.toolOutput, primaryMessage);

  let category: ToolErrorTriageCategory = deterministicErrorCategory(evidence.combinedText, repeatCount);
  let confidence = repeatCount >= 3 ? 1 : 0.7;
  let classifier: 'loop_guard' | 's1' | 'deterministic' = repeatCount >= 3 ? 'loop_guard' : 'deterministic';

  if (repeatCount < 3 && input.ctx.decisions) {
    try {
      const verdict = await input.ctx.decisions.choice({
        prompt: 'Classify this tool execution failure so the agent chooses the right next recovery step.',
        state: JSON.stringify({
          toolName: input.toolName,
          errorCode,
          exitCode: evidence.exitCode,
          repeatCount,
          message: primaryMessage.slice(0, 600),
          tail: evidence.tailLines.slice(0, 800),
        }),
        options: TOOL_ERROR_TRIAGE_OPTIONS,
        signal: input.ctx.signal,
      });
      if (!verdict.abstained && verdict.selectedId) {
        category = verdict.selectedId;
        confidence = verdict.confidence ?? 0.85;
        classifier = 's1';
      }
    } catch {
      classifier = 'deterministic';
    }
  }

  let distilledSummary: string | undefined;
  if (evidence.combinedText.length > 4_000 && input.ctx.supportModel) {
    try {
      const summary = await input.ctx.supportModel.generateText({
        system:
          'Distill this oversized tool failure into at most 4 concise bullet lines. Preserve exact error codes, exit code, failing file/line numbers, and root cause.',
        prompt: JSON.stringify({
          toolName: input.toolName,
          errorCode,
          exitCode: evidence.exitCode,
          category,
          head: evidence.combinedText.slice(0, 1_500),
          tail: evidence.tailLines,
        }),
        maxOutputTokens: 180,
        signal: input.ctx.signal,
      });
      if (summary.text.trim()) {
        distilledSummary = summary.text.trim();
      }
    } catch {
      distilledSummary = undefined;
    }
  }

  const preservedErrorText =
    distilledSummary !== undefined
      ? distilledSummary + '\\n\\n[Tail evidence]\\n' + evidence.tailLines
      : evidence.combinedText.length > 4_000
        ? evidence.combinedText.slice(0, 1_400) + '\\n\\n[...omitted...]\\n\\n' + evidence.tailLines
        : primaryMessage;

  return {
    success: false,
    ...(errorCode ? { code: errorCode } : {}),
    ...(evidence.exitCode !== undefined ? { exitCode: evidence.exitCode } : {}),
    error: preservedErrorText,
    triage: {
      category,
      confidence,
      classifier,
      repeatCount,
      guidance: guidanceForErrorCategory(category, input.toolName, repeatCount),
    },
  };
}

function isCandidateProtected(item: DotAgentsHistoryPruneCandidate, isMidTurn: boolean, maxMessageIndex: number): boolean {
  if (isMidTurn) {
    return item.messageIndex >= Math.max(0, maxMessageIndex - PROTECTED_MID_TURN_RECENT_ITEMS);
  }
  return item.ageTurns < PROTECTED_RECENT_TURNS;
}

function isHysteresisBlocked(estimatedTokens: number, utilizationRatio: number, lastPrunedAtTokens?: number): boolean {
  if (typeof lastPrunedAtTokens !== 'number' || !Number.isFinite(lastPrunedAtTokens)) return false;
  if (utilizationRatio >= EMERGENCY_UTILIZATION_RATIO) return false;
  return estimatedTokens - lastPrunedAtTokens < MIN_PRUNE_HYSTERESIS_TOKENS;
}

async function classifyPruneBatchWithS1(
  batch: readonly DotAgentsHistoryPruneCandidate[],
  currentGoal: string,
  ctx: DotAgentsContext<Record<string, unknown>>,
): Promise<{ usedS1: boolean; decisions: Map<string, 'keep' | 'mask'> }> {
  const decisions = new Map<string, 'keep' | 'mask'>();
  if (batch.length === 0 || !ctx.decisions) return { usedS1: false, decisions };

  const questions = batch.map((item) => ({
    kind: 'choice' as const,
    id: item.toolCallId!,
    prompt: 'Should this older tool output stay verbatim or be masked with a short placeholder to save context?',
    options: [
      { id: 'mask', description: 'Safe to mask: stale listing, verbose log, or already superseded observation.' },
      { id: 'keep', description: 'Keep verbatim: active requirement, exact diff/error, or key data needed for current goal.' },
    ],
  }));
  const statePayload = JSON.stringify({
    currentGoal: currentGoal.slice(0, 500),
    candidates: batch.map((item) => ({
      id: item.toolCallId,
      toolName: item.toolName,
      ageTurns: item.ageTurns,
      isError: Boolean(item.isError),
      chars: item.charLength,
      filePath: item.filePathHint,
      preview: item.preview,
    })),
  });

  try {
    if (typeof ctx.decisions.askMany === 'function') {
      const answers = await ctx.decisions.askMany({
        state: statePayload,
        questions,
        signal: ctx.signal,
      });
      for (const item of batch) {
        const ans = answers[item.toolCallId!];
        if (ans && ans.kind === 'choice' && !ans.abstained && (ans.selectedId === 'keep' || ans.selectedId === 'mask')) {
          decisions.set(item.toolCallId!, ans.selectedId);
        }
      }
      return { usedS1: true, decisions };
    }
    const verdicts = await Promise.all(
      batch.map(async (item) => {
        const verdict = await ctx.decisions!.choice({
          prompt: 'Should this older tool output stay verbatim or be masked to save context?',
          state: JSON.stringify({
            currentGoal: currentGoal.slice(0, 400),
            toolName: item.toolName,
            ageTurns: item.ageTurns,
            isError: Boolean(item.isError),
            preview: item.preview,
          }),
          options: [
            { id: 'mask', description: 'Safe to mask with a short placeholder.' },
            { id: 'keep', description: 'Keep verbatim for the current goal.' },
          ],
          signal: ctx.signal,
        });
        return { id: item.toolCallId!, verdict };
      }),
    );
    for (const entry of verdicts) {
      if (!entry.verdict.abstained && (entry.verdict.selectedId === 'keep' || entry.verdict.selectedId === 'mask')) {
        decisions.set(entry.id, entry.verdict.selectedId);
      }
    }
    return { usedS1: true, decisions };
  } catch {
    return { usedS1: false, decisions };
  }
}

export async function planHistoryPrune(input: {
  estimatedTokens: number;
  contextWindow: number;
  utilizationRatio: number;
  stepNumber: number;
  isMidTurn: boolean;
  currentGoal: string;
  lastPrunedAtTokens?: number;
  items: readonly DotAgentsHistoryPruneCandidate[];
  ctx: DotAgentsContext<Record<string, unknown>>;
}): Promise<DotAgentsHistoryPruneResult | undefined> {
  if (input.contextWindow <= 0 || input.items.length === 0) return undefined;
  if (input.utilizationRatio < HIGH_WATERMARK_RATIO) return undefined;
  if (isHysteresisBlocked(input.estimatedTokens, input.utilizationRatio, input.lastPrunedAtTokens)) {
    return undefined;
  }

  const targetTokens = Math.floor(input.contextWindow * LOW_WATERMARK_RATIO);
  let projectedTokens = input.estimatedTokens;
  let tokensSaved = 0;
  let droppedReasoningCount = 0;
  let maskedCount = 0;
  let compactedInputCount = 0;
  const operations: DotAgentsHistoryPruneOperation[] = [];
  const maskedCallIds = new Set<string>();

  const maxMessageIndex = input.items.reduce((max, item) => Math.max(max, item.messageIndex), 0);

  for (const item of input.items) {
    if (isCandidateProtected(item, input.isMidTurn, maxMessageIndex)) continue;
    if (item.kind === 'reasoning') {
      operations.push({ op: 'drop_reasoning', messageIndex: item.messageIndex, partIndex: item.partIndex });
      projectedTokens = Math.max(0, projectedTokens - item.estimatedTokens);
      tokensSaved += item.estimatedTokens;
      droppedReasoningCount += 1;
    }
  }

  const latestReadByPath = new Map<string, string>();
  for (const item of input.items) {
    if (item.kind !== 'tool-result' || !item.toolCallId || !item.filePathHint) continue;
    if (!item.toolName || !FILE_READ_TOOL_NAMES.has(item.toolName)) continue;
    latestReadByPath.set(item.filePathHint, item.toolCallId);
  }

  for (const item of input.items) {
    if (isCandidateProtected(item, input.isMidTurn, maxMessageIndex)) continue;
    if (item.kind !== 'tool-result' || !item.toolCallId || !item.filePathHint) continue;
    if (!item.toolName || !FILE_READ_TOOL_NAMES.has(item.toolName)) continue;
    const latestId = latestReadByPath.get(item.filePathHint);
    if (latestId && latestId !== item.toolCallId && item.charLength >= MIN_MASKABLE_TOOL_RESULT_CHARS) {
      const replacement = '[pruned: superseded read of ' + item.filePathHint + ' (' + item.charLength + ' chars)]';
      operations.push({ op: 'mask_tool_result', toolCallId: item.toolCallId, replacement });
      maskedCallIds.add(item.toolCallId);
      const saved = Math.max(0, item.estimatedTokens - Math.ceil(replacement.length / 3.2));
      projectedTokens = Math.max(0, projectedTokens - saved);
      tokensSaved += saved;
      maskedCount += 1;
    }
  }

  for (const item of input.items) {
    if (isCandidateProtected(item, input.isMidTurn, maxMessageIndex)) continue;
    if (item.kind !== 'tool-call-input' || !item.toolCallId || !item.isError) continue;
    if (item.charLength <= MAX_ERROR_TOOL_INPUT_CHARS) continue;
    operations.push({
      op: 'compact_tool_input',
      toolCallId: item.toolCallId,
      replacementInput: {
        pruned: true,
        toolName: item.toolName ?? 'tool',
        originalChars: item.charLength,
      },
    });
    const saved = Math.max(0, item.estimatedTokens - 24);
    projectedTokens = Math.max(0, projectedTokens - saved);
    tokensSaved += saved;
    compactedInputCount += 1;
  }

  let usedS1 = false;
  if (projectedTokens > targetTokens) {
    const sessionKey = input.ctx.session.conversationId ?? input.ctx.session.runId ?? 'default';
    const keptCallIds = getKeptCandidateSet(sessionKey);
    const allEligible = input.items
      .filter(
        (item) =>
          item.kind === 'tool-result' &&
          Boolean(item.toolCallId) &&
          !maskedCallIds.has(item.toolCallId!) &&
          !keptCallIds.has(item.toolCallId!) &&
          !isCandidateProtected(item, input.isMidTurn, maxMessageIndex) &&
          item.charLength >= MIN_MASKABLE_TOOL_RESULT_CHARS,
      )
      .sort((a, b) => b.estimatedTokens - a.estimatedTokens || b.ageTurns - a.ageTurns);

    const maxBatches = input.ctx.decisions ? MAX_S1_BATCHES_PER_PASS : Math.ceil(allEligible.length / MAX_S1_CANDIDATES_PER_PASS);
    let offset = 0;
    for (let batchIndex = 0; batchIndex < maxBatches && projectedTokens > targetTokens && offset < allEligible.length; batchIndex += 1) {
      const batch = allEligible.slice(offset, offset + MAX_S1_CANDIDATES_PER_PASS);
      offset += batch.length;

      const batchClassification = await classifyPruneBatchWithS1(batch, input.currentGoal, input.ctx);
      if (batchClassification.usedS1) usedS1 = true;

      for (const [callId, decision] of batchClassification.decisions.entries()) {
        if (decision === 'keep') recordKeptCandidate(sessionKey, callId);
      }

      const orderedBatch = [...batch].sort((a, b) => {
        const aMask = batchClassification.decisions.get(a.toolCallId!) === 'mask' ? 0 : 1;
        const bMask = batchClassification.decisions.get(b.toolCallId!) === 'mask' ? 0 : 1;
        if (aMask !== bMask) return aMask - bMask;
        return b.ageTurns - a.ageTurns;
      });

      for (const item of orderedBatch) {
        if (projectedTokens <= targetTokens) break;
        const decision = batchClassification.decisions.get(item.toolCallId!);
        if (decision === 'keep') continue;
        if (!batchClassification.usedS1 && item.isError && item.ageTurns <= PROTECTED_RECENT_TURNS + 1) continue;
        const replacement =
          '[pruned tool_result: ' +
          (item.toolName ?? 'tool') +
          ' (' +
          item.charLength +
          ' chars) — re-run tool if exact output is needed]';
        operations.push({ op: 'mask_tool_result', toolCallId: item.toolCallId!, replacement });
        maskedCallIds.add(item.toolCallId!);
        const saved = Math.max(0, item.estimatedTokens - Math.ceil(replacement.length / 3.2));
        projectedTokens = Math.max(0, projectedTokens - saved);
        tokensSaved += saved;
        maskedCount += 1;
      }
    }
  }

  if (operations.length === 0) return undefined;

  const metadata: DotAgentsHistoryPruneMetadata = {
    tokensSaved,
    maskedCount,
    droppedReasoningCount,
    compactedInputCount,
    strategy: usedS1 ? (droppedReasoningCount > 0 || compactedInputCount > 0 ? 'mixed' : 's1') : 'deterministic',
  };

  return { operations, metadata };
}
`;
