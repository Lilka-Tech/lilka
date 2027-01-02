export interface WavSpeechSpan {
  readonly start: number;
  readonly end: number;
}

export interface AlignedWordTiming {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface DetectWavSpeechOptions {
  readonly frameMs?: number;
  readonly minSpeechMs?: number;
  readonly bridgeSilenceMs?: number;
  readonly padMs?: number;
  readonly minRmsThreshold?: number;
}

interface ParsedPcm16Wav {
  readonly sampleRate: number;
  readonly channels: number;
  readonly dataStart: number;
  readonly sampleCount: number;
  readonly durationSec: number;
}

function parsePcm16WavHeader(raw: Buffer): ParsedPcm16Wav | null {
  if (raw.length < 44 || raw.toString('ascii', 0, 4) !== 'RIFF' || raw.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  const audioFormat = raw.readUInt16LE(20);
  const channels = raw.readUInt16LE(22);
  const sampleRate = raw.readUInt32LE(24);
  const bitsPerSample = raw.readUInt16LE(34);
  if (audioFormat !== 1 || bitsPerSample !== 16 || channels < 1 || sampleRate < 1) return null;

  let offset = 12;
  while (offset + 8 <= raw.length) {
    const id = raw.toString('ascii', offset, offset + 4);
    const size = raw.readUInt32LE(offset + 4);
    offset += 8;
    if (id === 'data') {
      const byteLength = Math.min(size, raw.length - offset);
      const frameBytes = channels * 2;
      const sampleCount = Math.floor(byteLength / frameBytes);
      if (sampleCount <= 0) return null;
      return { sampleRate, channels, dataStart: offset, sampleCount, durationSec: sampleCount / sampleRate };
    }
    offset += size + (size % 2);
  }
  return null;
}

function computeFrameRmsValues(raw: Buffer, wav: ParsedPcm16Wav, frameSamples: number): number[] {
  const rmsValues: number[] = [];
  const stride = wav.channels * 2;
  for (let start = 0; start < wav.sampleCount; start += frameSamples) {
    const end = Math.min(wav.sampleCount, start + frameSamples);
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const sample = raw.readInt16LE(wav.dataStart + i * stride) / 32_768;
      sumSq += sample * sample;
    }
    rmsValues.push(Math.sqrt(sumSq / Math.max(1, end - start)));
  }
  return rmsValues;
}

function estimateAdaptiveThreshold(rmsValues: readonly number[], minThreshold: number): number {
  if (rmsValues.length === 0) return minThreshold;
  const sorted = [...rmsValues].sort((a, b) => a - b);
  const floorIdx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.15));
  const peakIdx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.96));
  const noiseFloor = sorted[floorIdx] ?? 0;
  const speechPeak = sorted[peakIdx] ?? 0;
  if (speechPeak < minThreshold) return minThreshold;
  const dynamic = Math.max(noiseFloor * 4.2, noiseFloor + (speechPeak - noiseFloor) * 0.14);
  return Math.max(minThreshold, Math.min(dynamic, speechPeak * 0.65));
}

function mergeSpansWithBridge(rawSpans: readonly WavSpeechSpan[], bridgeSec: number, minSpeechSec: number): WavSpeechSpan[] {
  if (rawSpans.length === 0) return [];
  const merged: Array<{ start: number; end: number }> = [{ ...rawSpans[0] }];
  for (let i = 1; i < rawSpans.length; i += 1) {
    const next = rawSpans[i];
    const prev = merged[merged.length - 1];
    if (next && prev && next.start - prev.end <= bridgeSec) {
      prev.end = Math.max(prev.end, next.end);
    } else if (next) {
      merged.push({ ...next });
    }
  }
  return merged.filter((span) => span.end - span.start >= minSpeechSec);
}

/**
 * Detects actual voiced speech intervals inside a PCM16 WAV buffer so local ASR engines
 * without native word timestamps (such as Cohere Transcribe 2) never smear words across
 * long silent pauses before or after the user speaks.
 */
export function detectWavSpeechSpans(raw: Buffer, options?: DetectWavSpeechOptions): { durationSec: number; spans: WavSpeechSpan[] } {
  const wav = parsePcm16WavHeader(raw);
  if (!wav) return { durationSec: 0, spans: [] };

  const frameMs = Math.max(10, options?.frameMs ?? 20);
  const frameSec = frameMs / 1000;
  const frameSamples = Math.max(1, Math.round(wav.sampleRate * frameSec));
  const rmsValues = computeFrameRmsValues(raw, wav, frameSamples);
  const threshold = estimateAdaptiveThreshold(rmsValues, options?.minRmsThreshold ?? 0.0045);

  const rawSpans: WavSpeechSpan[] = [];
  let activeStart: number | null = null;
  for (let i = 0; i < rmsValues.length; i += 1) {
    const voiced = (rmsValues[i] ?? 0) >= threshold;
    if (voiced && activeStart === null) {
      activeStart = i * frameSec;
    } else if (!voiced && activeStart !== null) {
      rawSpans.push({ start: activeStart, end: i * frameSec });
      activeStart = null;
    }
  }
  if (activeStart !== null) {
    rawSpans.push({ start: activeStart, end: wav.durationSec });
  }

  const bridgeSec = Math.max(0.05, (options?.bridgeSilenceMs ?? 450) / 1000);
  const minSpeechSec = Math.max(0.04, (options?.minSpeechMs ?? 120) / 1000);
  const padSec = Math.max(0, (options?.padMs ?? 100) / 1000);

  const merged = mergeSpansWithBridge(rawSpans, bridgeSec, minSpeechSec).map((span) => ({
    start: Number(Math.max(0, span.start - padSec).toFixed(3)),
    end: Number(Math.min(wav.durationSec, span.end + padSec).toFixed(3)),
  }));

  // Collapse any padding overlaps after edge expansion.
  const compacted = mergeSpansWithBridge(merged, 0.02, minSpeechSec);
  return { durationSec: Number(wav.durationSec.toFixed(3)), spans: compacted };
}

function wordWeight(token: string): number {
  const letters = token.replace(/[^\p{L}\p{N}]/gu, '').length;
  return Math.max(2, letters);
}

function mapActiveOffsetToClock(activeOffset: number, spans: readonly WavSpeechSpan[]): number {
  let remaining = Math.max(0, activeOffset);
  for (const span of spans) {
    const len = Math.max(0.001, span.end - span.start);
    if (remaining <= len) return span.start + remaining;
    remaining -= len;
  }
  return spans[spans.length - 1]?.end ?? 0;
}

/**
 * Distributes transcript tokens proportionally by character weight across ONLY the
 * detected voiced speech spans, skipping silent pauses cleanly.
 */
export function alignWordsToSpeechSpans(text: string, spans: readonly WavSpeechSpan[], fallbackDurationSec = 1): AlignedWordTiming[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const effectiveSpans: WavSpeechSpan[] = spans.length > 0 ? [...spans] : [{ start: 0, end: Math.max(0.2, fallbackDurationSec) }];
  const totalVoicedSec = effectiveSpans.reduce((acc, s) => acc + Math.max(0.01, s.end - s.start), 0);
  const weights = tokens.map(wordWeight);
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const words: AlignedWordTiming[] = [];
  let cursorWeight = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const w = weights[i] ?? 2;
    if (!token) continue;
    const startOffset = (cursorWeight / totalWeight) * totalVoicedSec;
    cursorWeight += w;
    const endOffset = (cursorWeight / totalWeight) * totalVoicedSec;
    const start = Number(mapActiveOffsetToClock(startOffset, effectiveSpans).toFixed(3));
    const end = Number(Math.max(start + 0.04, mapActiveOffsetToClock(endOffset, effectiveSpans)).toFixed(3));
    words.push({ start, end, text: token });
  }
  return words;
}
