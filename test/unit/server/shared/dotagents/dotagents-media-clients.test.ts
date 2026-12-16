import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDotAgentsAudioClient } from '@/server/shared/dotagents/dotagents-audio.client';
import { createDotAgentsImageClient } from '@/server/shared/dotagents/dotagents-image.client';
import { createDotAgentsTranscriptionClient } from '@/server/shared/dotagents/dotagents-transcription.client';
import { createDotAgentsVideoClient } from '@/server/shared/dotagents/dotagents-video.client';

describe('dotagents multimodal media clients', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  async function makeWorkspace(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-media-client-'));
    dirs.push(dir);
    return dir;
  }

  it('saves generated audio via OpenAI-compatible /audio/speech endpoint into .lilka/generated/audio', async () => {
    const root = await makeWorkspace();
    const fakeMp3 = Uint8Array.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00]);
    const fetchMock = async () =>
      new Response(fakeMp3, {
        status: 200,
        headers: { 'content-type': 'audio/mpeg' },
      });

    const client = createDotAgentsAudioClient({
      id: 'local-tts/kokoro',
      modelName: 'kokoro',
      provider: 'local-tts',
      baseUrl: 'http://127.0.0.1:8880/v1',
      apiKey: 'secret',
      getSpeechModel: async () => null,
      mediaPolicy: { outputRoot: root, projectRoot: root },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await client.generateSpeech({ text: 'Hello Lilka multimodal world', voice: 'alloy', format: 'mp3' });
    expect(result.format).toBe('mp3');
    expect(result.audio.mimeType).toBe('audio/mpeg');
    expect(result.audio.relativePath.startsWith('.lilka/generated/audio/')).toBe(true);
    const written = await readFile(result.audio.path);
    expect(new Uint8Array(written)).toEqual(fakeMp3);
  });

  it('wraps Google TTS raw PCM16 output into a valid WAV file', async () => {
    const root = await makeWorkspace();
    const pcm = Buffer.alloc(64, 1);
    const fetchMock = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { data: pcm.toString('base64'), mimeType: 'audio/L16;codec=pcm;rate=24000' } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );

    const client = createDotAgentsAudioClient({
      id: 'google/gemini-2.5-flash-preview-tts',
      modelName: 'gemini-2.5-flash-preview-tts',
      provider: 'google',
      apiKey: 'google-key',
      getSpeechModel: async () => null,
      mediaPolicy: { outputRoot: root, projectRoot: root },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await client.generateSpeech({ text: 'Teste de voz', voice: 'Kore' });
    expect(result.format).toBe('wav');
    expect(result.audio.mimeType).toBe('audio/wav');
    const written = await readFile(result.audio.path);
    expect(written.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(written.subarray(8, 12).toString('ascii')).toBe('WAVE');
  });

  it('transcribes local audio via local whisper runner callback and validates file existence', async () => {
    const root = await makeWorkspace();
    const audioPath = join(root, 'sample.mp3');
    await writeFile(audioPath, Buffer.from([1, 2, 3, 4]));

    const client = createDotAgentsTranscriptionClient({
      id: 'whisper-local/base',
      modelName: 'base',
      provider: 'whisper-local',
      runLocalWhisper: async (req) => ({
        sourcePath: req.path,
        transcript: 'Olá mundo',
        language: req.language ?? 'pt',
        durationSeconds: 1.5,
        segments: [{ start: 0, end: 1.5, text: 'Olá mundo' }],
      }),
      mediaPolicy: { outputRoot: root, projectRoot: root },
    });

    const result = await client.transcribe({ path: 'sample.mp3', language: 'pt' });
    expect(result.transcript).toBe('Olá mundo');
    expect(result.provider).toBe('whisper-local');
    expect(result.segments).toHaveLength(1);
  });

  it('rejects empty prompts on image and video clients cleanly', async () => {
    const root = await makeWorkspace();
    const imageClient = createDotAgentsImageClient({
      id: 'openai/gpt-image-1',
      modelName: 'gpt-image-1',
      provider: 'openai',
      getImageModel: async () => null,
      mediaPolicy: { outputRoot: root, projectRoot: root },
    });
    await expect(imageClient.generate({ prompt: '   ' })).rejects.toThrow('DOTAGENTS_IMAGE_PROMPT_REQUIRED');

    const videoClient = createDotAgentsVideoClient({
      id: 'google/veo-3',
      modelName: 'veo-3',
      provider: 'google',
      getVideoModel: async () => null,
      mediaPolicy: { outputRoot: root, projectRoot: root },
    });
    await expect(videoClient.generate({ prompt: 'a sunset' })).rejects.toThrow('DOTAGENTS_VIDEO_PROVIDER_UNSUPPORTED');
  });
});
