import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { MEDIA_AUDIO_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-media-audio-tools.data';
import { MEDIA_IMAGE_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-media-image-tools.data';
import { createDotAgentsAudioClient } from '@/server/shared/dotagents/dotagents-audio.client';
import { createDotAgentsImageClient } from '@/server/shared/dotagents/dotagents-image.client';
import { createDotAgentsTranscriptionClient } from '@/server/shared/dotagents/dotagents-transcription.client';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';

const tempDirs: string[] = [];

async function createTempWorkspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'lilka-hf-media-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('Hugging Face media inference clients', () => {
  it('routes Hugging Face text-to-image and image-to-image requests to router.huggingface.co/hf-inference', async () => {
    const workspace = await createTempWorkspace();
    const calls: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const refPath = join(workspace, 'ref.png');
    await writeFile(refPath, fakePng);

    const client = createDotAgentsImageClient({
      id: 'huggingface/black-forest-labs/FLUX.1-schnell',
      modelName: 'black-forest-labs/FLUX.1-schnell',
      provider: 'huggingface',
      apiKey: 'hf_test_token',
      getImageModel: async () => null,
      mediaPolicy: { outputRoot: workspace, projectRoot: workspace },
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        calls.push({
          url: String(url),
          body: JSON.parse(String(init?.body ?? '{}')),
          auth: headers.get('authorization'),
        });
        return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } });
      }) as typeof fetch,
    });

    const t2i = await client.generate({ prompt: 'A minimalist robot', size: '512x512', seed: 42 });
    expect(t2i.images).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell');
    expect(calls[0]?.auth).toBe('Bearer hf_test_token');
    expect(calls[0]?.body).toEqual({ inputs: 'A minimalist robot', parameters: { width: 512, height: 512, seed: 42 } });

    const i2i = await client.generate({ prompt: 'Turn into watercolor', referenceImagePaths: [refPath] });
    expect(i2i.images).toHaveLength(1);
    expect(calls[1]?.body).toMatchObject({
      inputs: Buffer.from(fakePng).toString('base64'),
      parameters: { prompt: 'Turn into watercolor' },
    });
  });

  it('supports Hugging Face text-to-speech, text-to-audio, Replicate audio, and clear fallback errors', async () => {
    const workspace = await createTempWorkspace();
    const fakeAudio = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]);
    const requestedUrls: string[] = [];

    const hfAudio = createDotAgentsAudioClient({
      id: 'huggingface/facebook/musicgen-small',
      modelName: 'facebook/musicgen-small',
      provider: 'huggingface',
      apiKey: 'hf_audio_token',
      getSpeechModel: async () => null,
      mediaPolicy: { outputRoot: workspace, projectRoot: workspace },
      fetchImpl: (async (url: string | URL | Request) => {
        requestedUrls.push(String(url));
        return new Response(fakeAudio, { status: 200, headers: { 'content-type': 'audio/flac' } });
      }) as typeof fetch,
    });

    const gen = await hfAudio.generateAudio({ prompt: 'Lo-fi chill beat', durationSeconds: 8 });
    expect(gen.format).toBe('flac');
    expect(gen.audio.mimeType).toBe('audio/flac');
    expect(requestedUrls[0]).toBe('https://router.huggingface.co/hf-inference/models/facebook/musicgen-small');

    const tts = await hfAudio.generateSpeech({ text: 'Hello from Hugging Face' });
    expect(tts.format).toBe('flac');
    expect(requestedUrls[1]).toBe('https://router.huggingface.co/hf-inference/models/facebook/musicgen-small');

    const replicateAudio = createDotAgentsAudioClient({
      id: 'replicate/meta/musicgen',
      modelName: 'meta/musicgen',
      provider: 'replicate',
      apiKey: 'r8_token',
      getSpeechModel: async () => null,
      mediaPolicy: { outputRoot: workspace, projectRoot: workspace },
      fetchImpl: (async (url: string | URL | Request) => {
        const target = String(url);
        if (target.endsWith('/predictions')) {
          return new Response(JSON.stringify({ output: 'https://replicate.delivery/out.wav' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(fakeAudio, { status: 200, headers: { 'content-type': 'audio/wav' } });
      }) as typeof fetch,
    });
    const repResult = await replicateAudio.generateAudio({ prompt: 'Rain on rooftop', durationSeconds: 5 });
    expect(repResult.format).toBe('wav');

    const ttsOnlyCompat = createDotAgentsAudioClient({
      id: 'openai/tts-1',
      modelName: 'tts-1',
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      getSpeechModel: async () => null,
      mediaPolicy: { outputRoot: workspace, projectRoot: workspace },
      fetchImpl: (async () => new Response('Not Found', { status: 404 })) as typeof fetch,
    });
    await expect(ttsOnlyCompat.generateAudio({ prompt: 'Synth melody' })).rejects.toThrow('DOTAGENTS_AUDIO_GENERATION_UNSUPPORTED');
  });

  it('transcribes audio via Hugging Face Inference Router ASR endpoint', async () => {
    const workspace = await createTempWorkspace();
    const audioPath = join(workspace, 'clip.mp3');
    await writeFile(audioPath, new Uint8Array([0x49, 0x44, 0x33, 0x03]));

    const client = createDotAgentsTranscriptionClient({
      id: 'huggingface/openai/whisper-large-v3',
      modelName: 'openai/whisper-large-v3',
      provider: 'huggingface',
      apiKey: 'hf_asr_token',
      mediaPolicy: { outputRoot: workspace, projectRoot: workspace },
      fetchImpl: (async (url: string | URL | Request) => {
        expect(String(url)).toBe('https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3');
        return new Response(
          JSON.stringify({
            text: 'Olá mundo',
            chunks: [{ timestamp: [0, 2.5], text: 'Olá mundo' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof fetch,
    });

    const result = await client.transcribe({ path: audioPath, language: 'pt' });
    expect(result.transcript).toBe('Olá mundo');
    expect(result.durationSeconds).toBe(2.5);
    expect(result.segments).toEqual([{ start: 0, end: 2.5, text: 'Olá mundo' }]);
  });
});

describe('describe_image and generate_audio DotAgents tools (sandbox RPC)', () => {
  const runner = new DotAgentsScriptRunnerService();

  function baseContext(overrides: Partial<DotAgentsContext>): DotAgentsContext {
    return {
      model: {
        id: 'openai/gpt-4o-mini',
        provider: 'openai',
        generateText: async () => ({ text: 'ok' }),
        generateObject: async () => ({ object: {} as never }),
      },
      actor: { kind: 'agent', id: 'agent-1', name: 'tester', depth: 0 },
      workspace: { projectId: null, projectRoot: null, agentsRoot: '/tmp', globalAgentsRoot: '/tmp', cwd: '/tmp' },
      session: { runId: null, conversationId: null, taskId: null, principal: null },
      log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      host: {},
      ...overrides,
    };
  }

  it('executes describe_image returning structured caption, description, OCR, elements, and tags', async () => {
    const spec = MEDIA_IMAGE_TOOL_SPECS.find((item) => item.slug === 'describe_image');
    expect(spec).toBeDefined();

    const output = (await runner.execute({
      entrypoint: 'describe_image.ts',
      files: { 'describe_image.ts': spec!.source },
      args: { path: 'screen.png', detail: 'ocr', language: 'pt', includeOcr: true },
      dotAgentsContext: baseContext({
        vision: {
          id: 'google/gemini-2.5-flash',
          provider: 'google',
          generateText: async () => ({
            text: JSON.stringify({
              caption: 'Tela de login do Lilka',
              description: 'Interface escura com botão de entrar.',
              detectedText: ['Entrar', 'Lilka'],
              elements: ['button', 'input'],
              tags: ['ui', 'login'],
            }),
          }),
          generateObject: async () => ({ object: {} as never }),
        },
      }),
    })) as Record<string, unknown>;

    expect(output).toMatchObject({
      model: 'google/gemini-2.5-flash',
      provider: 'google',
      path: 'screen.png',
      caption: 'Tela de login do Lilka',
      detectedText: ['Entrar', 'Lilka'],
      elements: ['button', 'input'],
      tags: ['ui', 'login'],
    });
  });

  it('executes generate_audio via RPC and returns __lilka_render media marker', async () => {
    const spec = MEDIA_AUDIO_TOOL_SPECS.find((item) => item.slug === 'generate_audio');
    expect(spec).toBeDefined();

    let capturedPrompt = '';
    const output = (await runner.execute({
      entrypoint: 'generate_audio.ts',
      files: { 'generate_audio.ts': spec!.source },
      args: { prompt: 'Synthwave intro', kind: 'music', durationSeconds: 10, format: 'wav' },
      dotAgentsContext: baseContext({
        audio: {
          id: 'huggingface/facebook/musicgen-small',
          provider: 'huggingface',
          generateSpeech: async () => {
            throw new Error('should not call generateSpeech');
          },
          generateAudio: async (req) => {
            capturedPrompt = req.prompt;
            return {
              audio: {
                path: '/tmp/synthwave.wav',
                relativePath: 'synthwave.wav',
                fileName: 'synthwave.wav',
                mimeType: 'audio/wav',
                bytes: 2048,
              },
              format: 'wav',
              model: 'facebook/musicgen-small',
              provider: 'huggingface',
            };
          },
        },
      }),
    })) as Record<string, unknown>;

    expect(capturedPrompt).toBe('[music] Synthwave intro');
    expect(output).toMatchObject({
      __lilka_render: 'media',
      kind: 'audio',
      model: 'facebook/musicgen-small',
      provider: 'huggingface',
      format: 'wav',
    });
  });
});
