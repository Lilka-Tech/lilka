import { describe, expect, test } from 'bun:test';
import {
  buildChoiceLabelMap,
  buildPredicateLabels,
  buildScoreLabelMap,
  decodeChoiceFromZeroShot,
  decodePredicateFromZeroShot,
  decodeScoreFromZeroShot,
  formatDecisionSequence,
  runBatchZeroShotQuestions,
} from '@/server/lilka/models/application/services/local-nli-decisions.helper';
import { readPcm16Wav } from '@/server/lilka/models/application/services/wav-pcm-reader';
import { findOnnxPresetByModelName, getLocalPresetById, listLocalPresetsForSlot } from '@/shared/models/local-downloadable-models';

function buildWavBuffer(options: {
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  audioFormat?: number;
  samples: number[];
  extraChunk?: { id: string; body: Uint8Array };
}): Uint8Array {
  const sampleRate = options.sampleRate ?? 16_000;
  const channels = options.channels ?? 1;
  const bitsPerSample = options.bitsPerSample ?? 16;
  const audioFormat = options.audioFormat ?? 1;
  const dataBytes = options.samples.length * 2;
  const extraBytes = options.extraChunk ? 8 + options.extraChunk.body.byteLength + (options.extraChunk.body.byteLength % 2) : 0;
  const totalSize = 12 + 24 + extraBytes + 8 + dataBytes;
  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeAscii(8, 'WAVE');

  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * channels * bitsPerSample) / 8, true);
  view.setUint16(32, (channels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);

  let offset = 36;
  if (options.extraChunk) {
    writeAscii(offset, options.extraChunk.id);
    view.setUint32(offset + 4, options.extraChunk.body.byteLength, true);
    bytes.set(options.extraChunk.body, offset + 8);
    offset += 8 + options.extraChunk.body.byteLength + (options.extraChunk.body.byteLength % 2);
  }

  writeAscii(offset, 'data');
  view.setUint32(offset + 4, dataBytes, true);
  for (let i = 0; i < options.samples.length; i++) {
    view.setInt16(offset + 8 + i * 2, options.samples[i], true);
  }
  return bytes;
}

describe('wav-pcm-reader', () => {
  test('reads a standard 16kHz mono PCM16 WAV into normalized float32 samples', () => {
    const wav = buildWavBuffer({ samples: [0, 16384, -16384, 32767] });
    const parsed = readPcm16Wav(wav);
    expect(parsed.sampleRate).toBe(16_000);
    expect(parsed.samples).toHaveLength(4);
    expect(parsed.samples[0]).toBeCloseTo(0, 5);
    expect(parsed.samples[1]).toBeCloseTo(0.5, 4);
    expect(parsed.samples[2]).toBeCloseTo(-0.5, 4);
    expect(parsed.samples[3]).toBeCloseTo(1, 3);
  });

  test('skips intermediate LIST metadata chunks before locating data', () => {
    const extra = new Uint8Array([0x49, 0x4e, 0x46, 0x4f, 0x00]); // odd length to test word alignment
    const wav = buildWavBuffer({ samples: [8192, -8192], extraChunk: { id: 'LIST', body: extra } });
    const parsed = readPcm16Wav(wav);
    expect(parsed.samples).toHaveLength(2);
    expect(parsed.samples[0]).toBeCloseTo(0.25, 4);
    expect(parsed.samples[1]).toBeCloseTo(-0.25, 4);
  });

  test('downmixes stereo PCM16 frames to mono', () => {
    const wav = buildWavBuffer({ channels: 2, samples: [16384, 0, -16384, 16384] });
    const parsed = readPcm16Wav(wav);
    expect(parsed.samples).toHaveLength(2);
    expect(parsed.samples[0]).toBeCloseTo(0.25, 4);
    expect(parsed.samples[1]).toBeCloseTo(0, 4);
  });

  test('rejects invalid headers and non-PCM16 encodings', () => {
    expect(() => readPcm16Wav(new Uint8Array(10))).toThrow(/too short/i);
    const badFormat = buildWavBuffer({ audioFormat: 3, bitsPerSample: 32, samples: [0, 0] });
    expect(() => readPcm16Wav(badFormat)).toThrow(/PCM16/i);
  });
});

describe('local-nli-decisions helper', () => {
  test('maps predicate, choice, and score outputs cleanly', async () => {
    expect(formatDecisionSequence({ status: 'open' }, 'Should close?')).toBe('{"status":"open"}\n\nQuestion: Should close?');

    const pred = buildPredicateLabels('yes close it', 'keep open');
    expect(decodePredicateFromZeroShot({ sequence: 's', labels: pred.labels, scores: [0.85, 0.15] }, pred.trueLabel, pred.falseLabel)).toEqual({
      value: true,
      probability: 0.85,
      confidence: 0.7,
    });

    const choice = buildChoiceLabelMap([
      { id: 'bug', description: 'Software defect' },
      { id: 'feat', description: 'New feature' },
    ]);
    expect(decodeChoiceFromZeroShot({ sequence: 's', labels: [choice.labels[1], choice.labels[0]], scores: [0.9, 0.1] }, choice.labelToId)).toEqual({
      selectedId: 'feat',
      abstained: false,
      confidence: 0.9,
      probabilities: { feat: 0.9, bug: 0.1 },
    });

    const score = buildScoreLabelMap([
      { value: 1, label: 'Low' },
      { value: 3, label: 'High' },
    ]);
    expect(decodeScoreFromZeroShot({ sequence: 's', labels: score.labels, scores: [0.25, 0.75] }, score.labelToValue)).toEqual({
      expected: 2.5,
      confidence: 0.75,
      probabilities: { '1': 0.25, '3': 0.75 },
    });

    const batch = await runBatchZeroShotQuestions(
      'urgent outage',
      [
        { kind: 'predicate', id: 'p1', prompt: 'Is urgent?' },
        { kind: 'choice', id: 'c1', prompt: 'Route', options: [{ id: 'ops', description: 'Operations' }] },
        {
          kind: 'score',
          id: 's1',
          prompt: 'Severity',
          legend: [
            { value: 1, label: 'Low' },
            { value: 5, label: 'Critical' },
          ],
        },
      ],
      async (seq, labels) => ({ sequence: seq, labels, scores: labels.map((_, idx) => (idx === 0 ? 0.8 : 0.2)) }),
    );
    expect(batch.p1?.kind).toBe('predicate');
    expect(batch.c1?.kind).toBe('choice');
    expect(batch.s1?.kind).toBe('score');
  });
});

describe('local downloadable model preset catalog', () => {
  test('provides recommended ONNX presets with prefixes for multilingual E5 and Nomic', () => {
    const embeddings = listLocalPresetsForSlot('embeddings');
    expect(embeddings.some((p) => p.engine === 'local-onnx' && p.recommended)).toBe(true);
    const e5 = findOnnxPresetByModelName('Xenova/multilingual-e5-small');
    expect(e5?.queryPrefix).toBe('query: ');
    expect(e5?.passagePrefix).toBe('passage: ');
    expect(getLocalPresetById('onnx:onnx-community/whisper-base')?.slot).toBe('transcription');
    expect(getLocalPresetById('onnx:Xenova/mDeBERTa-v3-base-mnli-xnli')?.slot).toBe('decisions');
    expect(getLocalPresetById('ollama:qwen2.5:1.5b')?.slot).toBe('transcriptCleanup');
    expect(getLocalPresetById('ollama:qwen2.5vl:3b')?.slot).toBe('imageInput');
    expect(getLocalPresetById('unknown:model')).toBeUndefined();
  });
});
