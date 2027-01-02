import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

export interface AmbientNativePermissions {
  platform: string;
  accessibility: boolean;
  screenRecording: boolean;
  microphone: string;
  systemAudioSupported: boolean;
}

export interface AppleIntelligenceAvailability {
  available: boolean;
  code: string;
  reason: string;
}

export interface NativeHotkeyEvent {
  action: string;
  timestampMs: number;
}

export interface NativeActiveAppContext {
  bundleId: string;
  appName: string;
  pid: number;
}

export interface NativePasteResult {
  strategy: string;
  clipboardRestored: boolean;
  targetBundleId: string;
}

export interface NativeAudioInputDevice {
  id: string;
  name: string;
  isDefault: boolean;
  transport?: string;
  clamshellMuted?: boolean;
}

export interface NativeMicCaptureSummary {
  outputPath: string;
  durationMs: number;
  sampleCount: number;
  digitalSilence: boolean;
  peakRms: number;
  deviceName?: string;
}

export interface NativeAudioProcessActivity {
  pid: number;
  processObjectId: number;
  bundleId: string;
  appName: string;
  isRunningInput: boolean;
  isRunningOutput: boolean;
}

export interface NativeDualTrackStatus {
  active: boolean;
  paused: boolean;
  micMuted: boolean;
  micRms: number;
  sourceRms: number;
  elapsedMs: number;
  sourceSilenceWarning: boolean;
  micSilenceWarning: boolean;
}

export interface NativeDualTrackSummary {
  micOutputPath: string;
  sourceOutputPath: string;
  durationMs: number;
  micSamples: number;
  sourceSamples: number;
  sourceDroppedSamples: number;
  micDigitalSilence: boolean;
  sourceDigitalSilence: boolean;
}

export interface NativeEchoAssessment {
  startMs: number;
  endMs: number;
  signal: 'bleed' | 'local' | 'uncertain';
  localShare: number;
  localBurstFrames: number;
}

export interface NativeProcessVisualsResponse {
  marks: Array<{
    id: string;
    t0: number;
    t1: number;
    boxNorm: [number, number, number, number];
    shape: string;
    strokes: number[];
    on?: string | null;
    pin?: number | null;
    description: string;
  }>;
  keyframes: Array<{
    index: number;
    tMs: number;
    reason: string;
    file: string;
    cleanFile: string;
    cropFile?: string | null;
    markIds: string[];
    event: string;
  }>;
  contactSheet: string | null;
}

export interface NativeDisplayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NativeLiveSceneState {
  active: boolean;
  frameSeq: number;
  timestampMs: number;
  sceneDiff: number;
  settledMs: number;
  displayBounds: NativeDisplayBounds;
  scaleFactor: number;
}

export interface NativeLiveFrameJpeg {
  base64: string;
  width: number;
  height: number;
  frameSeq: number;
  timestampMs: number;
  displayBounds: NativeDisplayBounds;
  scaleFactor: number;
}

export interface NativeOcrTextBlock {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface NativeHumanInterruptEvent {
  action: string;
  reason: string;
  sourcePid: number;
  x: number;
  y: number;
  displacementPx: number;
  timestampMs: number;
}

export interface NativeMicVadEvent {
  kind: 'speech_start' | 'speech_chunk' | 'speech_end';
  utteranceId: number;
  timestampMs: number;
  rms: number;
  pcm16Base64?: string;
  sampleRate?: number;
  audioPath?: string;
  durationMs?: number;
}

export interface AmbientNativeAddon {
  ping(): string;
  isSupported(): boolean;
  checkPermissionsJson(): string;
  requestScreenCaptureAccess(): boolean;
  openSystemSettingsPane(kind: string): boolean;
  appleIntelligenceAvailabilityJson(): string;
  beginAppleIntelligenceWarmth(instructions: string): number;
  endAppleIntelligenceWarmth(): number;
  cleanTranscriptAppleIntelligence(instructions: string, text: string, temperature?: number, timeoutMs?: number): string;
  startHotkeyTap(configJson: string): void;
  stopHotkeyTap(): void;
  updateHotkeyConfig(configJson: string): void;
  setHotkeyAnnotateRecording(active: boolean): void;
  setHotkeyAnnotateDrawing(active: boolean): void;
  setHotkeyDictationActive(active: boolean): void;
  setHotkeyHandoffActive(active: boolean): void;
  setHotkeyCaptureMode(active: boolean): void;
  drainCapturedKeysJson(): string;
  drainHotkeyEventsJson(): string;
  startHumanInterruptWatch(ignoredPids?: number[] | null): void;
  updateHumanInterruptIgnoredPids(ignoredPids: number[]): void;
  setHumanInterruptActuationWindow(active: boolean): void;
  drainHumanInterruptsJson(): string;
  stopHumanInterruptWatch(): void;
  startLiveScreenWatch(displayId?: number | null, excludePid?: number | null): void;
  stopLiveScreenWatch(): void;
  markLiveSceneBaseline(): void;
  pollLiveSceneStateJson(): string;
  grabLiveFrameJpegJson(maxWidth?: number | null, quality?: number | null, cropNorm?: [number, number, number, number] | null): string;
  ocrLiveFrameJson(cropNorm?: [number, number, number, number] | null): string;
  startScreenRecording(outputPath: string, displayId?: number | null, excludePid?: number | null): void;
  stopScreenRecordingJson(): string;
  readActiveAppContextJson(): string;
  copyTextToClipboard(text: string): void;
  pasteTextAtCursorJson(text: string, preserveClipboard: boolean): string;
  listAudioInputsJson(): string;
  startMicCapture(outputPath: string, deviceName?: string | null): void;
  stopMicCaptureJson(): string;
  setMicMuted(muted: boolean): void;
  currentMicRms(): number;
  startMicVadStream(outputDir: string, deviceName?: string | null, silenceMs?: number | null, thresholdRms?: number | null): void;
  drainMicVadEventsJson(): string;
  setMicVadDucked(ducked: boolean): void;
  stopMicVadStream(): void;
  listAudioProcessesJson(): string;
  startDualTrackCapture(optionsJson: string): void;
  stopDualTrackCaptureJson(): string;
  setDualTrackControls(paused?: boolean | null, micMuted?: boolean | null): void;
  dualTrackStatusJson(): string;
  assessWavEchoJson(micWavPath: string, sysWavPath: string, segmentsJson: string): string;
  processCaptureVisualsJson(requestJson: string): string;
}

let cachedAddon: AmbientNativeAddon | null | undefined;

export function ambientNativeCandidates(
  execPath: string,
  moduleDirectory: string,
  resourcesPath?: string,
  envOverride = process.env.LILKA_AMBIENT_NATIVE_PATH,
): string[] {
  const overridePath = envOverride?.trim();
  return [
    ...(overridePath ? [resolve(overridePath)] : []),
    ...(resourcesPath ? [resolve(resourcesPath, 'runtime/native/ambient-capture.node')] : []),
    resolve(dirname(execPath), '../native/ambient-capture.node'),
    resolve(moduleDirectory, '../../../../../../output/native/ambient-capture/ambient-capture.node'),
    resolve(process.cwd(), 'output/native/ambient-capture/ambient-capture.node'),
  ];
}

export function loadAmbientNativeAddon(): AmbientNativeAddon | null {
  if (cachedAddon !== undefined) return cachedAddon;
  if (process.platform !== 'darwin') {
    cachedAddon = null;
    return null;
  }
  const candidates = ambientNativeCandidates(process.execPath, __dirname, (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath);
  const binary = candidates.find(existsSync);
  if (!binary) {
    cachedAddon = null;
    return null;
  }
  try {
    cachedAddon = createRequire(resolve(__dirname, 'package.json'))(binary) as AmbientNativeAddon;
    return cachedAddon;
  } catch {
    cachedAddon = null;
    return null;
  }
}

export function resetAmbientNativeCacheForTests(): void {
  cachedAddon = undefined;
}
