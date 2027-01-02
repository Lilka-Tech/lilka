import { describe, expect, it } from 'bun:test';
import { alignWordsToSpeechSpans, detectWavSpeechSpans } from '@/server/lilka/tools/domain/services/wav-speech-alignment';

function synthesizePcm16Wav(durationSec: number, voicedIntervals: ReadonlyArray<{ start: number; end: number; amp?: number }>, sampleRate = 16_000): Buffer {
  const sampleCount = Math.round(durationSec * sampleRate);
  const dataBytes = sampleCount * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / sampleRate;
    const hit = voicedIntervals.find((seg) => t >= seg.start && t <= seg.end);
    const amp = hit ? (hit.amp ?? 0.15) : 0.0005;
    const sample = Math.round(Math.sin(2 * Math.PI * 220 * t) * amp * 32_767);
    buf.writeInt16LE(Math.max(-32_768, Math.min(32_767, sample)), 44 + i * 2);
  }
  return buf;
}

describe('wav-speech-alignment', () => {
  it('detects the real voiced span inside leading and trailing silence and aligns words only within speech', () => {
    const wav = synthesizePcm16Wav(12.8, [
      { start: 5.0, end: 6.1, amp: 0.12 },
      { start: 6.5, end: 7.8, amp: 0.11 },
    ]);

    const detected = detectWavSpeechSpans(wav, { bridgeSilenceMs: 450, padMs: 80 });
    expect(detected.durationSec).toBeCloseTo(12.8, 1);
    expect(detected.spans).toHaveLength(1);
    expect(detected.spans[0]?.start).toBeGreaterThanOrEqual(4.8);
    expect(detected.spans[0]?.start).toBeLessThanOrEqual(5.1);
    expect(detected.spans[0]?.end).toBeGreaterThanOrEqual(7.7);
    expect(detected.spans[0]?.end).toBeLessThanOrEqual(8.1);

    const words = alignWordsToSpeechSpans('Me diz o que é que está escrito aqui?', detected.spans, detected.durationSec);
    expect(words).toHaveLength(9);
    expect(words[0]?.start).toBeGreaterThanOrEqual(4.8);
    expect(words.at(-1)?.text).toBe('aqui?');
    expect(words.at(-1)?.end).toBeLessThanOrEqual(8.15);
  });

  it('splits distinct speech bursts separated by a long pause', () => {
    const wav = synthesizePcm16Wav(14, [
      { start: 1.0, end: 2.5, amp: 0.14 },
      { start: 9.0, end: 11.2, amp: 0.14 },
    ]);

    const detected = detectWavSpeechSpans(wav, { bridgeSilenceMs: 900, padMs: 100 });
    expect(detected.spans).toHaveLength(2);
    expect(detected.spans[0]?.end).toBeLessThan(3.0);
    expect(detected.spans[1]?.start).toBeGreaterThan(8.5);

    const words = alignWordsToSpeechSpans('Primeiro clique aqui depois abra lá', detected.spans, detected.durationSec);
    expect(words[0]?.start).toBeGreaterThanOrEqual(0.8);
    expect(words.at(-1)?.end).toBeLessThanOrEqual(11.4);
    expect(words.some((w) => w.start > 3.2 && w.end < 8.5)).toBe(false);
  });
});
