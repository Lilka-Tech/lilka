import { Injectable } from '@nestjs/common';

export type HandoffBusEventKind =
  | 'preflight_completed'
  | 'session_started'
  | 'session_stopped'
  | 'session_paused'
  | 'session_resumed'
  | 'output_mode_changed'
  | 'user_text'
  | 'user_utterance_final'
  | 'user_ink_mark'
  | 'screen_scene_changed'
  | 'plan_generated'
  | 'overlay_telemetry'
  | 'action_executed'
  | 'confirmation_requested'
  | 'confirmation_resolved'
  | 'topology_degraded'
  | 'tts_ready'
  | 'human_interrupt'
  | 'error';

export interface HandoffBusEvent {
  readonly seq: number;
  readonly sessionId: string;
  readonly kind: HandoffBusEventKind;
  readonly timestampMs: number;
  readonly detail?: Record<string, unknown>;
}

type HandoffBusListener = (event: HandoffBusEvent) => void;

const MAX_TIMELINE_EVENTS = 500;

function sanitizeDetail(detail: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!detail) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) {
    if (key === 'frameJpegBase64' || key === 'screenshotBase64' || key === 'audioBase64' || key === 'pcm16Base64') {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

@Injectable()
export class HandoffSessionBusService {
  private readonly timelines = new Map<string, HandoffBusEvent[]>();
  private readonly turnControllers = new Map<string, AbortController>();
  private readonly listeners = new Set<HandoffBusListener>();
  private seqCounter = 0;

  subscribe(listener: HandoffBusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(sessionId: string, kind: HandoffBusEventKind, detail?: Record<string, unknown>, timestampMs = Date.now()): HandoffBusEvent {
    const event: HandoffBusEvent = {
      seq: ++this.seqCounter,
      sessionId,
      kind,
      timestampMs,
      ...(detail ? { detail: sanitizeDetail(detail) } : {}),
    };

    const list = this.timelines.get(sessionId) ?? [];
    list.push(event);
    if (list.length > MAX_TIMELINE_EVENTS) {
      list.splice(0, list.length - MAX_TIMELINE_EVENTS);
    }
    this.timelines.set(sessionId, list);

    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Never allow a subscriber error to disrupt the event bus.
      }
    }

    return event;
  }

  beginTurn(sessionId: string): AbortController {
    this.abortActiveTurn(sessionId, 'superseded_by_new_turn');
    const controller = new AbortController();
    this.turnControllers.set(sessionId, controller);
    return controller;
  }

  getActiveSignal(sessionId: string): AbortSignal | undefined {
    return this.turnControllers.get(sessionId)?.signal;
  }

  abortActiveTurn(sessionId: string, reason: string): boolean {
    const existing = this.turnControllers.get(sessionId);
    if (!existing) return false;
    this.turnControllers.delete(sessionId);
    if (!existing.signal.aborted) {
      const abortErr = new Error(`Handoff turn aborted: ${reason}`);
      abortErr.name = 'AbortError';
      existing.abort(abortErr);
    }
    return true;
  }

  triggerHumanInterrupt(sessionId: string, source: 'mouse' | 'escape' | 'hotkey' | 'barge_in' | 'ui_stop', timestampMs = Date.now()): HandoffBusEvent {
    this.abortActiveTurn(sessionId, `human_interrupt:${source}`);
    return this.publish(sessionId, 'human_interrupt', { source }, timestampMs);
  }

  getTimeline(sessionId: string): HandoffBusEvent[] {
    return [...(this.timelines.get(sessionId) ?? [])];
  }

  clearSession(sessionId: string): void {
    this.abortActiveTurn(sessionId, 'session_cleared');
    this.timelines.delete(sessionId);
  }
}
