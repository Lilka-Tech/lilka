import type { MeetingDetectionMode, MeetingPolicy } from '@/shared/models/ambient-capture.schema';
import { type CallServiceMatch, matchCallService, sanitizeExternalLabel } from './meeting-catalog';

/**
 * Pure, clock-injectable passive meeting detection state machine.
 * Adapted from anomalyco/hex `src/meeting/detection/detector.rs`
 * (MIT License, Copyright (c) 2026 Christopher Langton).
 */

export const SHORT_STABILITY_MS = 2_000;
export const LONG_STABILITY_MS = 20_000;
export const ABSENT_FOR_RESET_MS = 30_000;
export const CALL_ENDED_AFTER_MS = 10_000;

export interface PassiveAudioObservation {
  pid: number;
  bundleId: string;
  appName: string;
  isRunningInput: boolean;
  isRunningOutput: boolean;
  browserUrl?: string | null;
  windowTitle?: string | null;
}

export interface MeetingOffer {
  offerId: string;
  providerKey: string;
  sourceLabel: string;
  bundleId: string;
  appName: string;
  pid: number;
  browserUrl?: string | null;
  windowTitle?: string | null;
  detectedAtMs: number;
}

export type MeetingDetectorTransition =
  | { type: 'none' }
  | { type: 'offer'; offer: MeetingOffer; policy: 'auto' | 'ask' }
  | { type: 'withdraw_offer'; offerId: string }
  | { type: 'call_ended_during_recording'; providerKey: string; sourceLabel: string };

type SnoozeState =
  | { kind: 'clear' }
  | { kind: 'offered'; offer: MeetingOffer; lastPresentMs: number }
  | { kind: 'kept'; providerKey: string; lastPresentMs: number }
  | { kind: 'stopped'; providerKey: string; lastPresentMs: number }
  | { kind: 'timed_out'; providerKey: string; lastPresentMs: number };

interface RankedCandidate {
  proc: PassiveAudioObservation;
  match: CallServiceMatch;
}

function rankCallCandidates(processes: readonly PassiveAudioObservation[]): RankedCandidate[] {
  return processes
    .filter((proc) => proc.isRunningInput)
    .flatMap((proc) => {
      const match = matchCallService({ bundleId: proc.bundleId, appName: proc.appName, browserUrl: proc.browserUrl, windowTitle: proc.windowTitle });
      return match ? [{ proc, match }] : [];
    })
    .sort((a, b) => Number(a.match.sourceKind === 'browser_call') - Number(b.match.sourceKind === 'browser_call'));
}

function processMatchesProvider(proc: PassiveAudioObservation, providerKey: string): boolean {
  if (!proc.isRunningInput && !proc.isRunningOutput) return false;
  const match = matchCallService({ bundleId: proc.bundleId, appName: proc.appName, browserUrl: proc.browserUrl, windowTitle: proc.windowTitle });
  return match?.providerKey === providerKey;
}

export class MeetingDetectorMachine {
  private offerSeq = 0;
  private pending: { providerKey: string; firstSeenMs: number; lastSeenMs: number; requiredMs: number } | null = null;
  private snooze: SnoozeState = { kind: 'clear' };
  private activeRecording: { providerKey: string; sourceLabel: string; lastPresentMs: number; callEndSignalled: boolean } | null = null;

  observe(
    processes: readonly PassiveAudioObservation[],
    policies: Record<string, MeetingPolicy>,
    nowMs: number,
    defaultMode: MeetingDetectionMode = 'auto',
  ): MeetingDetectorTransition {
    if (this.activeRecording) return this.observeActiveRecording(processes, nowMs);
    const primary = rankCallCandidates(processes)[0] ?? null;
    if (!primary) {
      this.pending = null;
      return this.checkSnoozeExpiry(nowMs);
    }
    return this.evaluateCandidate(primary, policies, nowMs, defaultMode);
  }

  getActiveOffer(): MeetingOffer | null {
    return this.snooze.kind === 'offered' ? this.snooze.offer : null;
  }

  acceptOffer(offerId: string, nowMs: number): MeetingOffer | null {
    if (this.snooze.kind !== 'offered' || this.snooze.offer.offerId !== offerId) return null;
    const offer = this.snooze.offer;
    this.snooze = { kind: 'kept', providerKey: offer.providerKey, lastPresentMs: nowMs };
    this.activeRecording = { providerKey: offer.providerKey, sourceLabel: offer.sourceLabel, lastPresentMs: nowMs, callEndSignalled: false };
    return offer;
  }

  markManualRecordingStarted(providerKey: string, sourceLabel: string, nowMs: number): string | null {
    const withdrawn = this.snooze.kind === 'offered' ? this.snooze.offer.offerId : null;
    this.snooze = { kind: 'kept', providerKey, lastPresentMs: nowMs };
    this.activeRecording = { providerKey, sourceLabel, lastPresentMs: nowMs, callEndSignalled: false };
    return withdrawn;
  }

  dismissOffer(offerId: string, nowMs: number): boolean {
    if (this.snooze.kind !== 'offered' || this.snooze.offer.offerId !== offerId) return false;
    this.snooze = { kind: 'kept', providerKey: this.snooze.offer.providerKey, lastPresentMs: nowMs };
    return true;
  }

  timeoutOffer(offerId: string, nowMs: number): boolean {
    if (this.snooze.kind !== 'offered' || this.snooze.offer.offerId !== offerId) return false;
    this.snooze = { kind: 'timed_out', providerKey: this.snooze.offer.providerKey, lastPresentMs: nowMs };
    return true;
  }

  recordingStopped(nowMs: number): void {
    const key = this.activeRecording?.providerKey;
    this.activeRecording = null;
    if (key) this.snooze = { kind: 'stopped', providerKey: key, lastPresentMs: nowMs };
  }

  keepRecordingAfterCallEnd(nowMs: number): void {
    if (!this.activeRecording) return;
    this.activeRecording.lastPresentMs = nowMs;
    this.activeRecording.callEndSignalled = false;
  }

  private observeActiveRecording(processes: readonly PassiveAudioObservation[], nowMs: number): MeetingDetectorTransition {
    const activeRec = this.activeRecording;
    if (!activeRec) return { type: 'none' };
    if (processes.some((proc) => processMatchesProvider(proc, activeRec.providerKey))) {
      activeRec.lastPresentMs = nowMs;
      activeRec.callEndSignalled = false;
      return { type: 'none' };
    }
    if (!activeRec.callEndSignalled && nowMs - activeRec.lastPresentMs >= CALL_ENDED_AFTER_MS) {
      activeRec.callEndSignalled = true;
      return { type: 'call_ended_during_recording', providerKey: activeRec.providerKey, sourceLabel: activeRec.sourceLabel };
    }
    return { type: 'none' };
  }

  private evaluateCandidate(
    primary: RankedCandidate,
    policies: Record<string, MeetingPolicy>,
    nowMs: number,
    defaultMode: MeetingDetectionMode,
  ): MeetingDetectorTransition {
    const effectivePolicy: MeetingPolicy = policies[primary.match.providerKey] ?? defaultMode;
    if (effectivePolicy === 'never') {
      this.pending = null;
      return { type: 'none' };
    }
    if (this.isProviderSnoozed(primary.match.providerKey, nowMs)) return { type: 'none' };
    if (!this.advanceStability(primary.match.providerKey, primary.match.requiresLongStability, nowMs)) return { type: 'none' };

    const offer = this.createOffer(primary, nowMs);
    this.pending = null;
    this.snooze = { kind: 'offered', offer, lastPresentMs: nowMs };
    return { type: 'offer', offer, policy: effectivePolicy };
  }

  private isProviderSnoozed(providerKey: string, nowMs: number): boolean {
    if (this.snooze.kind === 'clear') return false;
    const snoozedKey = this.snooze.kind === 'offered' ? this.snooze.offer.providerKey : this.snooze.providerKey;
    if (snoozedKey !== providerKey) return false;
    this.snooze.lastPresentMs = nowMs;
    return true;
  }

  private advanceStability(providerKey: string, requiresLongStability: boolean, nowMs: number): boolean {
    const requiredMs = requiresLongStability ? LONG_STABILITY_MS : SHORT_STABILITY_MS;
    if (!this.pending || this.pending.providerKey !== providerKey) {
      this.pending = { providerKey, firstSeenMs: nowMs, lastSeenMs: nowMs, requiredMs };
      return false;
    }
    this.pending.lastSeenMs = nowMs;
    return nowMs - this.pending.firstSeenMs >= this.pending.requiredMs;
  }

  private createOffer(primary: RankedCandidate, nowMs: number): MeetingOffer {
    this.offerSeq += 1;
    return {
      offerId: `offer-${nowMs}-${this.offerSeq}`,
      providerKey: primary.match.providerKey,
      sourceLabel: primary.match.label,
      bundleId: primary.proc.bundleId,
      appName: sanitizeExternalLabel(primary.proc.appName, primary.match.label),
      pid: primary.proc.pid,
      browserUrl: primary.proc.browserUrl ?? null,
      windowTitle: primary.proc.windowTitle ? sanitizeExternalLabel(primary.proc.windowTitle, '', 120) : null,
      detectedAtMs: nowMs,
    };
  }

  private checkSnoozeExpiry(nowMs: number): MeetingDetectorTransition {
    if (this.snooze.kind === 'clear') return { type: 'none' };
    if (nowMs - this.snooze.lastPresentMs < ABSENT_FOR_RESET_MS) return { type: 'none' };
    const withdrawnOfferId = this.snooze.kind === 'offered' ? this.snooze.offer.offerId : null;
    this.snooze = { kind: 'clear' };
    return withdrawnOfferId ? { type: 'withdraw_offer', offerId: withdrawnOfferId } : { type: 'none' };
  }
}
