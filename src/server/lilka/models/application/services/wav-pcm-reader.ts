export interface ParsedPcmWav {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly durationSeconds: number;
}

interface WavChunkMetadata {
  audioFormat: number;
  numChannels: number;
  sampleRate: number;
  bitsPerSample: number;
  dataOffset: number;
  dataSize: number;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[start + i] ?? 0);
  }
  return out;
}

function assertValidWavMeta(raw: {
  audioFormat: number | null;
  numChannels: number;
  sampleRate: number;
  bitsPerSample: number;
  dataOffset: number | null;
  dataSize: number;
}): WavChunkMetadata {
  if (raw.audioFormat === null || raw.numChannels < 1 || raw.sampleRate < 1 || raw.dataOffset === null) {
    throw new Error('Invalid WAV file: missing fmt or data chunk.');
  }
  if (raw.audioFormat !== 1 || raw.bitsPerSample !== 16) {
    throw new Error(`Unsupported WAV encoding: expected PCM16 (format=1, bits=16), received format=${raw.audioFormat}, bits=${raw.bitsPerSample}.`);
  }
  return {
    audioFormat: raw.audioFormat,
    numChannels: raw.numChannels,
    sampleRate: raw.sampleRate,
    bitsPerSample: raw.bitsPerSample,
    dataOffset: raw.dataOffset,
    dataSize: raw.dataSize,
  };
}

function locateWavChunks(buffer: Uint8Array, view: DataView): WavChunkMetadata {
  let audioFormat: number | null = null;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset: number | null = null;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(buffer, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && payloadStart + 16 <= buffer.byteLength) {
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = view.getUint16(payloadStart + 2, true);
      sampleRate = view.getUint32(payloadStart + 4, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = Math.min(payloadStart + chunkSize, buffer.byteLength) - payloadStart;
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }
  return assertValidWavMeta({ audioFormat, numChannels, sampleRate, bitsPerSample, dataOffset, dataSize });
}

function decodePcm16Frames(view: DataView, meta: WavChunkMetadata): Float32Array {
  const bytesPerFrame = meta.numChannels * 2;
  const frameCount = Math.floor(meta.dataSize / bytesPerFrame);
  const samples = new Float32Array(frameCount);

  for (let frame = 0; frame < frameCount; frame++) {
    const frameStart = meta.dataOffset + frame * bytesPerFrame;
    let sum = 0;
    for (let ch = 0; ch < meta.numChannels; ch++) {
      sum += view.getInt16(frameStart + ch * 2, true) / 32768;
    }
    samples[frame] = sum / meta.numChannels;
  }
  return samples;
}

/**
 * Reads a standard PCM16 RIFF/WAVE buffer into normalized mono float32 samples (`[-1, 1]`).
 * Walks sub-chunks cleanly so metadata chunks like `LIST`, `JUNK`, or `INFO` before `data` do not
 * corrupt the sample offset.
 */
export function readPcm16Wav(buffer: Uint8Array): ParsedPcmWav {
  if (buffer.byteLength < 44) {
    throw new Error('WAV file is too short to contain a valid RIFF header.');
  }
  if (readAscii(buffer, 0, 4) !== 'RIFF' || readAscii(buffer, 8, 4) !== 'WAVE') {
    throw new Error('Invalid WAV header: expected RIFF/WAVE container.');
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const meta = locateWavChunks(buffer, view);
  const samples = decodePcm16Frames(view, meta);
  return {
    samples,
    sampleRate: meta.sampleRate,
    durationSeconds: Number((samples.length / meta.sampleRate).toFixed(3)),
  };
}
