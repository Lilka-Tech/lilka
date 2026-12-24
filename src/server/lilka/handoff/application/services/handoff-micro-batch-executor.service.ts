import { Inject, Injectable, Optional } from '@nestjs/common';
import type { DotAgentsDecisionsClient } from '@/shared/dotagents-sdk';
import type { HandoffAction, HandoffConfirmationPolicy, HandoffOverlayTelemetry, HandoffSafetyAssessment } from '@/shared/models/handoff.schema';
import type { DesktopActionResult, DesktopControlPort } from '../../domain/contracts/desktop-control.port';
import type { HandoffActiveApp } from '../../domain/contracts/handoff-cognition.port';
import { WorkBrowserShortcutAdapter } from '../../outbound/adapters/work-browser-shortcut.adapter';
import { HandoffSafetyService, type PendingConfirmationInfo } from './handoff-safety.service';

const DEFAULT_MAX_BATCH = 4;
const DEFAULT_SCENE_DIFF_ABORT_THRESHOLD = 0.35;

export interface ExecutedActionStep {
  readonly index: number;
  readonly action: HandoffAction;
  readonly executed: boolean;
  readonly assessment: HandoffSafetyAssessment;
  readonly result?: DesktopActionResult;
  readonly skippedReason?: string;
}

export interface MicroBatchExecutionInput {
  readonly sessionId: string;
  readonly actions: readonly HandoffAction[];
  readonly desktop: DesktopControlPort;
  readonly activeApp?: HandoffActiveApp | null;
  readonly policy: HandoffConfirmationPolicy;
  readonly protectedBundleIds: readonly string[];
  readonly userPrompt?: string;
  readonly screenText?: string | null;
  readonly decisionsClient?: DotAgentsDecisionsClient | null;
  readonly maxBatchActions?: number;
  readonly sceneDiffAbortThreshold?: number;
  readonly signal?: AbortSignal;
  readonly getLatestSceneDiff?: () => number;
  readonly onOverlayTelemetry?: (telemetry: HandoffOverlayTelemetry) => void;
  readonly onConfirmationPending?: (info: PendingConfirmationInfo) => void;
  readonly onStepCompleted?: (step: ExecutedActionStep) => void;
}

export type MicroBatchAbortReason = 'human_interrupt' | 'unexpected_scene_diff' | 'blocked_by_safety' | 'confirmation_rejected' | 'action_failed';

export interface MicroBatchExecutionResult {
  readonly steps: ExecutedActionStep[];
  readonly executedCount: number;
  readonly aborted: boolean;
  readonly abortReason?: MicroBatchAbortReason;
  readonly done: boolean;
  readonly askUserMessage?: string;
}

interface SingleStepOutcome {
  readonly step?: ExecutedActionStep;
  readonly executedDelta: number;
  readonly stopReason?: MicroBatchAbortReason;
  readonly done?: boolean;
  readonly askUserMessage?: string;
}

type DesktopActionHandler = (action: HandoffAction, desktop: DesktopControlPort, app: string | undefined, signal?: AbortSignal) => Promise<DesktopActionResult>;

function positionFields(action: HandoffAction): Partial<HandoffOverlayTelemetry> {
  return {
    ...(action.x !== undefined ? { x: action.x } : {}),
    ...(action.y !== undefined ? { y: action.y } : {}),
    ...(action.box ? { box: action.box } : {}),
  };
}

type OverlayTelemetryBuilder = (action: HandoffAction) => HandoffOverlayTelemetry | null;

function buildClickTelemetry(action: HandoffAction): HandoffOverlayTelemetry {
  const fallbackLabel = action.kind === 'secondary_click' ? 'Right click' : 'Click';
  return { kind: 'ripple', ...positionFields(action), label: action.label || fallbackLabel, tone: 'action', ttlMs: 1_200 };
}

function buildDragTelemetry(action: HandoffAction): HandoffOverlayTelemetry {
  return {
    kind: 'drag_preview',
    ...positionFields(action),
    ...(action.endX !== undefined ? { endX: action.endX } : {}),
    ...(action.endY !== undefined ? { endY: action.endY } : {}),
    label: action.label || 'Dragging',
    tone: 'action',
    ttlMs: 1_500,
  };
}

function buildTextEditTelemetry(action: HandoffAction): HandoffOverlayTelemetry | null {
  if (!action.box && action.x === undefined) return null;
  return { kind: 'highlight', ...positionFields(action), label: action.label || 'Typing', tone: 'action', ttlMs: 1_200 };
}

const PRE_ACTION_TELEMETRY_BUILDERS = new Map<HandoffAction['kind'], OverlayTelemetryBuilder>([
  ['guide_highlight', (a) => ({ kind: 'guide_callout', ...positionFields(a), label: a.label || a.message || 'Here', tone: 'guide', ttlMs: 5_000 })],
  ['click', buildClickTelemetry],
  ['secondary_click', buildClickTelemetry],
  ['drag', buildDragTelemetry],
  ['set_value', buildTextEditTelemetry],
  ['type_text', buildTextEditTelemetry],
  ['select_text', buildTextEditTelemetry],
]);

function buildPreActionTelemetry(action: HandoffAction): HandoffOverlayTelemetry | null {
  return PRE_ACTION_TELEMETRY_BUILDERS.get(action.kind)?.(action) ?? null;
}

const DESKTOP_ACTION_HANDLERS = new Map<HandoffAction['kind'], DesktopActionHandler>([
  [
    'list_apps',
    async (_action, desktop, _app, signal) => {
      const apps = await desktop.listApps({ signal });
      return { ok: true, data: apps, rawText: apps.map((a) => a.name).join(', ') };
    },
  ],
  [
    'list_windows',
    async (_action, desktop, app, signal) => {
      const windows = await desktop.listWindows({ app }, { signal });
      return { ok: true, data: windows, rawText: windows.map((w) => w.title).join(', ') };
    },
  ],
  [
    'query',
    async (action, desktop, app, signal) => {
      const elements = await desktop.query({ app, windowId: action.windowId, text: action.queryText, role: action.queryRole }, { signal });
      return { ok: true, data: elements, rawText: `Found ${elements.length} element(s).` };
    },
  ],
  [
    'get_app_state',
    async (action, desktop, app, signal) => {
      const state = await desktop.getAppState({ app, windowId: action.windowId, includeScreenshot: action.includeScreenshot ?? false }, { signal });
      return { ok: true, data: state, rawText: state.rawText };
    },
  ],
  [
    'click',
    (action, desktop, app, signal) => desktop.click({ elementId: action.elementId, x: action.x, y: action.y, app, windowId: action.windowId }, { signal }),
  ],
  [
    'secondary_click',
    (action, desktop, app, signal) =>
      desktop.performSecondaryAction({ elementId: action.elementId, x: action.x, y: action.y, app, windowId: action.windowId }, { signal }),
  ],
  [
    'scroll',
    (action, desktop, app, signal) =>
      desktop.scroll({ elementId: action.elementId, x: action.x, y: action.y, deltaX: action.deltaX, deltaY: action.deltaY, app }, { signal }),
  ],
  [
    'drag',
    (action, desktop, app, signal) =>
      desktop.drag({ startX: action.x ?? 0, startY: action.y ?? 0, endX: action.endX ?? action.x ?? 0, endY: action.endY ?? action.y ?? 0, app }, { signal }),
  ],
  ['type_text', (action, desktop, app, signal) => desktop.typeText({ text: action.text ?? '', app, elementId: action.elementId }, { signal })],
  ['press_key', (action, desktop, app, signal) => desktop.pressKey({ key: action.key ?? 'return', modifiers: action.modifiers, app }, { signal })],
  ['set_value', (action, desktop, app, signal) => desktop.setValue({ elementId: action.elementId, text: action.text ?? '', app }, { signal })],
  [
    'select_text',
    (action, desktop, app, signal) => desktop.selectText({ elementId: action.elementId, text: action.text, cursorMode: action.cursorMode, app }, { signal }),
  ],
]);

async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

@Injectable()
export class HandoffMicroBatchExecutorService {
  constructor(
    @Inject(HandoffSafetyService) private readonly safety: HandoffSafetyService,
    @Optional() @Inject(WorkBrowserShortcutAdapter) private readonly workBrowserShortcut?: WorkBrowserShortcutAdapter,
  ) {}

  async executeBatch(input: MicroBatchExecutionInput): Promise<MicroBatchExecutionResult> {
    const maxBatch = Math.max(1, Math.min(input.maxBatchActions ?? DEFAULT_MAX_BATCH, 6));
    const batch = input.actions.slice(0, maxBatch);
    const diffThreshold = input.sceneDiffAbortThreshold ?? DEFAULT_SCENE_DIFF_ABORT_THRESHOLD;

    const steps: ExecutedActionStep[] = [];
    let executedCount = 0;
    let baselineSceneDiff = input.getLatestSceneDiff?.() ?? 0;

    for (let index = 0; index < batch.length; index += 1) {
      const preCheck = this.checkPreStepAbort(index, baselineSceneDiff, diffThreshold, input);
      if (preCheck.abortReason) return { steps, executedCount, aborted: true, abortReason: preCheck.abortReason, done: false };
      baselineSceneDiff = preCheck.nextBaseline;

      const outcome = await this.executeSingleStep(index, batch[index], input);
      this.recordStepOutcome(steps, outcome, input);
      executedCount += outcome.executedDelta;

      const terminal = this.toTerminalBatchResult(steps, executedCount, outcome);
      if (terminal) return terminal;
    }

    return { steps, executedCount, aborted: false, done: false };
  }

  private recordStepOutcome(steps: ExecutedActionStep[], outcome: SingleStepOutcome, input: MicroBatchExecutionInput): void {
    if (!outcome.step) return;
    steps.push(outcome.step);
    input.onStepCompleted?.(outcome.step);
  }

  private toTerminalBatchResult(steps: ExecutedActionStep[], executedCount: number, outcome: SingleStepOutcome): MicroBatchExecutionResult | null {
    if (outcome.stopReason) return { steps, executedCount, aborted: true, abortReason: outcome.stopReason, done: false };
    if (!outcome.done) return null;
    return { steps, executedCount, aborted: false, done: true, ...(outcome.askUserMessage ? { askUserMessage: outcome.askUserMessage } : {}) };
  }

  private checkPreStepAbort(
    index: number,
    baselineSceneDiff: number,
    threshold: number,
    input: MicroBatchExecutionInput,
  ): { abortReason?: MicroBatchAbortReason; nextBaseline: number } {
    if (input.signal?.aborted) return { abortReason: 'human_interrupt', nextBaseline: baselineSceneDiff };
    if (index === 0 || !input.getLatestSceneDiff) return { nextBaseline: baselineSceneDiff };
    const currentDiff = input.getLatestSceneDiff();
    if (currentDiff >= threshold && currentDiff !== baselineSceneDiff) {
      return { abortReason: 'unexpected_scene_diff', nextBaseline: currentDiff };
    }
    return { nextBaseline: currentDiff };
  }

  private async executeSingleStep(index: number, action: HandoffAction, input: MicroBatchExecutionInput): Promise<SingleStepOutcome> {
    const gated = await this.evaluateSafetyAndConfirmation(index, action, input);
    if (!gated.ok) return gated.outcome;

    const telemetry = buildPreActionTelemetry(action);
    if (telemetry) input.onOverlayTelemetry?.(telemetry);

    const nonActuating = await this.tryExecuteNonActuatingAction(index, action, gated.assessment, input.signal);
    if (nonActuating) return nonActuating;

    const result = await this.dispatchSingleAction(action, input);
    const step: ExecutedActionStep = {
      index,
      action,
      executed: result.ok,
      assessment: gated.assessment,
      result,
      ...(result.ok ? {} : { skippedReason: result.error }),
    };
    return { step, executedDelta: result.ok ? 1 : 0, ...(result.ok ? {} : { stopReason: 'action_failed' }) };
  }

  private async evaluateSafetyAndConfirmation(
    index: number,
    action: HandoffAction,
    input: MicroBatchExecutionInput,
  ): Promise<{ ok: true; assessment: HandoffSafetyAssessment } | { ok: false; outcome: SingleStepOutcome }> {
    const assessment = await this.safety.assessAction({
      action,
      activeApp: input.activeApp,
      policy: input.policy,
      protectedBundleIds: input.protectedBundleIds,
      userPrompt: input.userPrompt,
      screenText: input.screenText,
      decisionsClient: input.decisionsClient,
      signal: input.signal,
    });
    if (input.signal?.aborted) return { ok: false, outcome: { executedDelta: 0, stopReason: 'human_interrupt' } };
    if (assessment.level === 'block') {
      return {
        ok: false,
        outcome: { step: { index, action, executed: false, assessment, skippedReason: assessment.reason }, executedDelta: 0, stopReason: 'blocked_by_safety' },
      };
    }
    if (assessment.level === 'confirm_user') {
      const gate = await this.runConfirmationGate(index, action, assessment, input);
      if (gate) return { ok: false, outcome: gate };
    }
    return { ok: true, assessment };
  }

  private async runConfirmationGate(
    index: number,
    action: HandoffAction,
    assessment: HandoffSafetyAssessment,
    input: MicroBatchExecutionInput,
  ): Promise<SingleStepOutcome | null> {
    input.onOverlayTelemetry?.({ kind: 'highlight', ...positionFields(action), label: action.label || 'Confirm action', tone: 'confirm', ttlMs: 30_000 });
    const decision = await this.safety.requestConfirmation({
      sessionId: input.sessionId,
      action,
      assessment,
      signal: input.signal,
      onPending: input.onConfirmationPending,
    });
    if (input.signal?.aborted) return { executedDelta: 0, stopReason: 'human_interrupt' };
    if (decision.approved) return null;
    return {
      step: { index, action, executed: false, assessment, skippedReason: 'User declined confirmation.' },
      executedDelta: 0,
      stopReason: 'confirmation_rejected',
    };
  }

  private async tryExecuteNonActuatingAction(
    index: number,
    action: HandoffAction,
    assessment: HandoffSafetyAssessment,
    signal?: AbortSignal,
  ): Promise<SingleStepOutcome | null> {
    if (action.kind === 'guide_highlight') {
      const result: DesktopActionResult = { ok: true, rawText: `Highlighted "${action.label || 'target'}" (guide mode, no click).` };
      return { step: { index, action, executed: true, assessment, result }, executedDelta: 1 };
    }
    if (action.kind === 'wait_settle') {
      const waitMs = action.waitMs ?? 300;
      await sleepAbortable(waitMs, signal);
      return { step: { index, action, executed: true, assessment, result: { ok: true, rawText: `Waited ${waitMs}ms` } }, executedDelta: 1 };
    }
    return this.tryBuildTerminalNonActuatingOutcome(index, action, assessment);
  }

  private tryBuildTerminalNonActuatingOutcome(index: number, action: HandoffAction, assessment: HandoffSafetyAssessment): SingleStepOutcome | null {
    if (action.kind === 'done') {
      return { step: { index, action, executed: true, assessment, result: { ok: true, rawText: action.message || 'Done' } }, executedDelta: 0, done: true };
    }
    if (action.kind === 'ask_user') {
      return {
        step: { index, action, executed: true, assessment, result: { ok: true, rawText: action.message || 'User input requested' } },
        executedDelta: 0,
        done: true,
        askUserMessage: action.message,
      };
    }
    return null;
  }

  private async dispatchSingleAction(action: HandoffAction, input: MicroBatchExecutionInput): Promise<DesktopActionResult> {
    const shortcutResult = await this.tryWorkBrowserShortcut(action, input);
    if (shortcutResult) return shortcutResult;

    const handler = DESKTOP_ACTION_HANDLERS.get(action.kind);
    if (!handler) return { ok: false, error: `Unsupported action kind: ${action.kind}` };

    try {
      return await handler(action, input.desktop, action.app ?? input.activeApp?.appName, input.signal);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async tryWorkBrowserShortcut(action: HandoffAction, input: MicroBatchExecutionInput): Promise<DesktopActionResult | null> {
    if (!this.workBrowserShortcut) return null;
    const outcome = await this.workBrowserShortcut.tryDispatch(action, { activeApp: input.activeApp, signal: input.signal });
    return outcome.handled && outcome.result ? outcome.result : null;
  }
}
