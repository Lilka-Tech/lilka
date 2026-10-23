import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { RemoteTranscriptionService } from '@/server/lilka/tools/application/services/remote-transcription.service';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';

it('uploads a voice prompt through the product route using the configured provider without local transcription', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-provider-upload-'));
  const previousDirectory = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  let received: { model: unknown; language: unknown; auth: string | null; file: string } | undefined;
  const provider = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      expect(new URL(request.url).pathname).toBe('/v1/audio/transcriptions');
      const form = await request.formData();
      received = {
        model: form.get('model'),
        language: form.get('language'),
        auth: request.headers.get('authorization'),
        file: await (form.get('file') as File).text(),
      };
      return Response.json({ text: 'Transcrição da fixture.', language: 'pt' });
    },
  });
  const app = Fastify();
  try {
    const remote = new RemoteTranscriptionService({
      findById: async () => ({ baseUrl: `${provider.url}v1`, apiKey: 'fixture-primary', credentials: [{ id: 'selected-key', apiKey: 'fixture-selected' }] }),
    } as never);
    const service = new TranscriptionService(
      { validatePath: async (path: string) => path } as never,
      {
        execute: async () => ({
          transcriptionBackend: 'openai-compatible',
          transcriptionProviderId: 'selected-provider',
          transcriptionModel: 'speech-fixture',
          transcriptionCredentialId: 'selected-key',
          transcriptionLanguage: 'pt-BR',
        }),
      } as never,
      remote,
    );
    (service as any).prepareAudioForWhisper = () => {
      throw new Error('Local transcription must not run');
    };
    const { AudioPromptController } = await import('@/server/lilka/tools/inbound/controllers/audio-prompt.controller');
    await new AudioPromptController({ httpAdapter: { getInstance: () => app } } as never, service).onModuleInit();
    const response = await app.inject({
      method: 'POST',
      url: '/api/audio-prompts?transcribe=true',
      headers: { 'content-type': 'audio/webm' },
      payload: Buffer.from('synthetic-audio-fixture'),
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ transcript: 'Transcrição da fixture.', model: 'speech-fixture', language: 'pt' });
    expect(received).toEqual({ model: 'speech-fixture', language: 'pt', auth: 'Bearer fixture-selected', file: 'synthetic-audio-fixture' });
    expect(response.body).not.toContain('fixture-selected');
  } finally {
    await app.close();
    provider.stop(true);
    if (previousDirectory === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDirectory;
    await rm(directory, { recursive: true, force: true });
  }
});
