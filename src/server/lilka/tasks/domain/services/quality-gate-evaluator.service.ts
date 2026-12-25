import { Injectable } from '@nestjs/common';
import type { QualityGateBypass, QualityGateResult } from '../../domain/use-cases/types';
import type { StepExecutionRecord } from '../types/task.types';

const PASS_STATUSES = new Set(['pass', 'passed', 'approved', 'aprovado', 'ok']);
const FAIL_STATUSES = new Set(['fail', 'failed', 'rejected', 'reprovado', 'changes_required', 'changes_requested', 'request_changes', 'needs_work', 'blocked']);

const FENCED_JSON_BLOCK_RE = /```(?:json|JSON)?\s*\r?\n([\s\S]*?)```/g;
const ANCHORED_PASS_LINE_RE =
  /^\s*(?:[-*]\s*)?(?:\*\*)?(?:review_status|status|verdict|veredito|resultado)(?:\*\*)?\s*[:=]\s*(?:\*\*)?(?:pass|passed|aprovado|approved|ok)\b/im;
const ANCHORED_FAIL_LINE_RE =
  /^\s*(?:[-*]\s*)?(?:\*\*)?(?:review_status|status|verdict|veredito|resultado)(?:\*\*)?\s*[:=]\s*(?:\*\*)?(?:fail|failed|reprovado|rejected|changes_required|changes_requested|request_changes)\b/im;

const MAX_RECAP_SUMMARY_CHARS = 1600;
const MAX_RECAP_ARTIFACTS = 25;

type JsonObjectSpan = { start: number; end: number };

export type ReworkContinuationInput = {
  previousObservations?: string | null;
  previousArtifacts?: string[] | null;
  actionItems: string;
};

function readExplicitVerdictFlag(record: { passed?: unknown; approved?: unknown }): boolean | undefined {
  if (typeof record.passed === 'boolean') return record.passed;
  return typeof record.approved === 'boolean' ? record.approved : undefined;
}

function readFeedbackText(rawFeedback: unknown, fallbackText: string): string {
  return typeof rawFeedback === 'string' && rawFeedback.trim() ? rawFeedback.trim() : fallbackText;
}

function readOptionalWalkthrough(rawWalkthrough: unknown): string | undefined {
  return typeof rawWalkthrough === 'string' && rawWalkthrough.trim() ? rawWalkthrough.trim() : undefined;
}

function parseWalkthroughOnlyObject(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const walkthrough = readOptionalWalkthrough((parsed as { walkthrough?: unknown }).walkthrough);
    return walkthrough ?? null;
  } catch {
    return null;
  }
}

function parseVerdictObject(raw: string, fallbackText: string): QualityGateResult | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as { passed?: unknown; approved?: unknown; feedback?: unknown; status?: unknown; walkthrough?: unknown };
    const normalizedStatus = typeof record.status === 'string' ? record.status.trim().toLowerCase() : '';
    const passed = resolveVerdictBoolean(readExplicitVerdictFlag(record), normalizedStatus);
    if (passed === null) return null;
    const walkthrough = readOptionalWalkthrough(record.walkthrough);
    return { passed, feedback: readFeedbackText(record.feedback, fallbackText), ...(walkthrough ? { walkthrough } : {}) };
  } catch {
    return null;
  }
}

function resolveVerdictBoolean(explicitPass: boolean | undefined, normalizedStatus: string): boolean | null {
  if (explicitPass !== undefined) return explicitPass;
  if (PASS_STATUSES.has(normalizedStatus)) return true;
  if (FAIL_STATUSES.has(normalizedStatus)) return false;
  return null;
}

type BraceScanState = {
  inString: boolean;
  escaped: boolean;
  openStack: number[];
  spans: JsonObjectSpan[];
};

function advanceStringChar(ch: string, state: BraceScanState): void {
  if (state.escaped) {
    state.escaped = false;
    return;
  }
  if (ch === '\\') state.escaped = true;
  else if (ch === '"') state.inString = false;
}

function advanceCodeChar(ch: string, index: number, state: BraceScanState): void {
  if (ch === '"') {
    state.inString = true;
  } else if (ch === '{') {
    state.openStack.push(index);
  } else if (ch === '}') {
    const start = state.openStack.pop();
    if (start !== undefined) state.spans.push({ start, end: index });
  }
}

function collectBalancedObjectSpans(text: string): JsonObjectSpan[] {
  const state: BraceScanState = { inString: false, escaped: false, openStack: [], spans: [] };
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (state.inString) advanceStringChar(ch, state);
    else advanceCodeChar(ch, index, state);
  }
  return state.spans;
}

function truncateCompactText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

function extractWalkthroughFromFencedBlocks(text: string): string | null {
  const matches = [...text.matchAll(FENCED_JSON_BLOCK_RE)];
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const candidate = matches[index][1]?.trim();
    const walkthrough = candidate ? parseWalkthroughOnlyObject(candidate) : null;
    if (walkthrough) return walkthrough;
  }
  return null;
}

function extractWalkthroughFromBalancedSpans(text: string): string | null {
  const spans = collectBalancedObjectSpans(text);
  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const span = spans[index];
    const walkthrough = parseWalkthroughOnlyObject(text.slice(span.start, span.end + 1));
    if (walkthrough) return walkthrough;
  }
  return null;
}

@Injectable()
export class QualityGateEvaluator {
  evaluate(output: string): QualityGateResult {
    const text = output.trim();
    const fencedDecision = this.extractFromFencedJsonBlocks(text);
    if (fencedDecision) return fencedDecision;

    const balancedDecision = this.extractFromBalancedJsonFromEnd(text);
    if (balancedDecision) return balancedDecision;

    return this.evaluateAnchoredVerdictLines(text);
  }

  extractWalkthrough(output: string): string | null {
    const text = output.trim();
    if (!text) return null;
    const verdict = this.extractFromFencedJsonBlocks(text) ?? this.extractFromBalancedJsonFromEnd(text);
    if (verdict?.walkthrough) return verdict.walkthrough;
    return extractWalkthroughFromFencedBlocks(text) ?? extractWalkthroughFromBalancedSpans(text);
  }

  private extractFromFencedJsonBlocks(text: string): QualityGateResult | null {
    const matches = [...text.matchAll(FENCED_JSON_BLOCK_RE)];
    for (let index = matches.length - 1; index >= 0; index -= 1) {
      const candidate = matches[index][1]?.trim();
      if (!candidate) continue;
      const decision = parseVerdictObject(candidate, text);
      if (decision) return decision;
    }
    return null;
  }

  private extractFromBalancedJsonFromEnd(text: string): QualityGateResult | null {
    const spans = collectBalancedObjectSpans(text);
    for (let index = spans.length - 1; index >= 0; index -= 1) {
      const span = spans[index];
      const decision = parseVerdictObject(text.slice(span.start, span.end + 1), text);
      if (decision) return decision;
    }
    return null;
  }

  private evaluateAnchoredVerdictLines(text: string): QualityGateResult {
    const fail = ANCHORED_FAIL_LINE_RE.test(text);
    const pass = ANCHORED_PASS_LINE_RE.test(text);
    return {
      passed: pass && !fail,
      feedback: text || 'Station did not produce structured evaluation feedback.',
    };
  }

  buildContinuationInput(input: ReworkContinuationInput): string {
    const stateParts: string[] = [];
    const summary = input.previousObservations?.trim();
    if (summary) {
      stateParts.push(`Previous work summary:\n${truncateCompactText(summary, MAX_RECAP_SUMMARY_CHARS)}`);
    }
    const artifacts = [...new Set((input.previousArtifacts ?? []).map((item) => item.trim()).filter(Boolean))].slice(0, MAX_RECAP_ARTIFACTS);
    if (artifacts.length > 0) {
      stateParts.push(`Produced artifacts:\n${artifacts.map((item) => `- ${item}`).join('\n')}`);
    }
    const actionItems = input.actionItems.trim() || 'Continue from the current state and complete the remaining items.';
    const sections: string[] = [];
    if (stateParts.length > 0) {
      sections.push(`<current_work_state>\n${stateParts.join('\n\n')}\n</current_work_state>`);
    }
    sections.push(`<next_action_items>\n${actionItems}\n</next_action_items>`);
    return sections.join('\n\n');
  }

  buildMaxRetriesFailureOutput(stepName: string, attempt: number, maxAttempts: number, feedback: string): string {
    const trimmedFeedback = feedback.trim() || 'No feedback provided.';
    return `Station "${stepName}" reached its maximum attempts (${attempt}/${maxAttempts}) without passing.\n\nFinal feedback:\n${trimmedFeedback}`;
  }

  buildBypassInput(feedback: string, failedReviewOutput: string, stepName: string, attempt: number, maxRetries: number): string {
    return [
      'A etapa de condição atingiu o limite de retries e foi liberada por bypass.',
      '',
      `Step de condição: ${stepName}`,
      `Tentativas: ${attempt}/${maxRetries}`,
      '',
      'Feedback final da condição:',
      feedback,
      '',
      'Saída completa da condição:',
      failedReviewOutput,
      '',
      'Continue para o próximo passo e mantenha explícito no resultado final que houve bypass da condição.',
    ].join('\n');
  }

  appendBypassSummary(output: string, bypasses: QualityGateBypass[]): string {
    if (bypasses.length === 0) return output;
    return [
      output,
      '',
      '---',
      'Bypass de condição aplicado:',
      ...bypasses.map(
        (bypass) =>
          `- ${bypass.stepName}: falhou ${bypass.attempt}/${bypass.maxRetries} tentativa(s) e foi liberado por bypass. Feedback final: ${bypass.feedback}`,
      ),
    ].join('\n');
  }

  updateLastCompletedStepOutput(stepExecutions: StepExecutionRecord[], output: string): void {
    for (let index = stepExecutions.length - 1; index >= 0; index -= 1) {
      if (stepExecutions[index].status !== 'completed') continue;
      stepExecutions[index] = {
        ...stepExecutions[index],
        output,
      };
      return;
    }
  }
}
