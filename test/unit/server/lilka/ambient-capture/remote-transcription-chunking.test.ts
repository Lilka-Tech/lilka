import { describe, expect, it } from 'bun:test';
import {
  alignWordsToKeyframes,
  buildCaptureSummaryMarkdown,
  buildClipboardHandoffPrompt,
} from '@/server/lilka/ambient-capture/domain/annotate/clipboard-prompt.builder';
import { sliceWavBufferIntoChunks } from '@/server/lilka/tools/application/services/remote-transcription.service';

function makePcm16Wav(durationSeconds: number, sampleRate = 16_000, channels = 1): Buffer {
  const numSamples = Math.floor(durationSeconds * sampleRate) * channels;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

describe('WAV chunking for long meeting audio', () => {
  it('returns single chunk when under limit and splits cleanly with accurate offsets when over limit', () => {
    const small = makePcm16Wav(2);
    const single = sliceWavBufferIntoChunks(small, 1024 * 1024);
    expect(single).not.toBeNull();
    expect(single!).toHaveLength(1);
    expect(single![0]!.offsetSeconds).toBe(0);

    // 10 seconds at 16 kHz mono PCM16 = 320,000 bytes of PCM payload.
    // Max chunk 100,000 bytes -> should split into 4 valid WAV chunks with monotonic offsets.
    const tenSec = makePcm16Wav(10);
    const chunks = sliceWavBufferIntoChunks(tenSec, 100_000);
    expect(chunks).not.toBeNull();
    expect(chunks!.length).toBeGreaterThanOrEqual(4);
    expect(chunks![0]!.offsetSeconds).toBe(0);
    for (let i = 0; i < chunks!.length; i += 1) {
      expect(chunks![i]!.buffer.toString('ascii', 0, 4)).toBe('RIFF');
      expect(chunks![i]!.buffer.toString('ascii', 8, 12)).toBe('WAVE');
      if (i > 0) expect(chunks![i]!.offsetSeconds).toBeGreaterThan(chunks![i - 1]!.offsetSeconds);
    }
    const totalPayload = chunks!.reduce((acc, c) => acc + c.buffer.length - 44, 0);
    expect(totalPayload).toBe(tenSec.length - 44);
  });
});

describe('Annotated capture summary & clipboard handoff prompt', () => {
  it('aligns word timings to keyframes and embeds all saved paths in the clipboard prompt', () => {
    const aligned = alignWordsToKeyframes(
      [
        {
          index: 1,
          tMs: 1_000,
          reason: 'draw',
          file: 'frames/frame-01.png',
          cleanFile: 'frames-clean/frame-01.png',
          cropFile: 'frames/frame-01-crop.png',
          markIds: ['m1'],
          event: 'circled',
        },
        { index: 2, tMs: 5_000, reason: 'cue', file: 'frames/frame-02.png', cleanFile: 'frames-clean/frame-02.png', markIds: [], event: 'cue' },
      ],
      [
        { start: 0.4, end: 0.9, text: 'olha' },
        { start: 1.0, end: 1.5, text: 'esse' },
        { start: 1.6, end: 2.0, text: 'botão' },
        { start: 4.5, end: 5.0, text: 'agora' },
        { start: 5.1, end: 5.5, text: 'trava' },
      ],
    );
    expect(aligned[0]!.said).toBe('olha esse botão');
    expect(aligned[1]!.said).toBe('agora trava');

    const input = {
      id: 'cap-1',
      title: 'Bug no checkout',
      bundlePath: '/tmp/cap-1',
      createdAtIso: '2026-12-23T21:00:00.000Z',
      durationMs: 49_000,
      appName: 'Zed',
      windowTitle: 'lilka — package.json',
      transcriptText: 'olha esse botão agora trava',
      keyframes: aligned,
      marks: [
        { id: 'm1', t0: 900, t1: 1200, boxNorm: [0.63, 0.36, 0.77, 0.58] as [number, number, number, number], shape: 'circle', description: 'circled region' },
      ],
      hasContactSheet: true,
      hasVideo: true,
      hasAudio: true,
      imageAnalysis: 'Botão Salvar está desabilitado com borda vermelha.',
      videoAnalysis: 'Usuário clica em Salvar e o modal permanece aberto sem resposta.',
    };

    const md = buildCaptureSummaryMarkdown(input);
    expect(md).toContain('# Bug no checkout');
    expect(md).toContain('Análise Visual Automática (imageInput)');
    expect(md).toContain('Análise de Vídeo Automática (videoInput)');

    const prompt = buildClipboardHandoffPrompt(input);
    expect(prompt).toContain('Capture folder: /tmp/cap-1');
    expect(prompt).toContain('- Prints: contact-sheet.png, frames/frame-01.png, frames/frame-01-crop.png, frames/frame-02.png');
    expect(prompt).toContain('- Audio: audio.wav');
    expect(prompt).toContain('- Video: recording.mp4');
    expect(prompt).toContain('- Analysis: image-analysis.md, video-analysis.md');
    expect(prompt).toContain('- #1 (0:01) “olha esse botão”');
    expect(prompt).toContain('① circled region x 0.63–0.77, y 0.36–0.58');

    const customWebmPrompt = buildClipboardHandoffPrompt({ ...input, videoFilename: 'recording.webm' });
    expect(customWebmPrompt).toContain('- Video: recording.webm');
  });
});
