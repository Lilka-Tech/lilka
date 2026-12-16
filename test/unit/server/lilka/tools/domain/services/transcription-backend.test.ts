import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';

describe('Transcription backend routing', () => {
  it('resolves a remote transcription catalog model from Console › Models and bypasses Whisper and ffmpeg', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'transcription-routing-'));
    try {
      const path = join(directory, 'prompt.webm');
      await writeFile(path, 'audio');
      let selected: unknown;
      const fakeDataSource = {
        getRepository: () => ({
          findOne: async () => ({
            id: 'model-remote-1',
            name: 'whisper-1',
            interactionKind: 'transcription',
            provider: {
              id: 'provider-openai',
              name: 'openai',
              baseUrl: 'https://api.openai.com/v1',
              apiKey: 'sk-test',
            },
          }),
        }),
      };
      const service = new TranscriptionService(
        { validatePath: async () => path } as any,
        {
          execute: async () => ({
            transcriptionModelId: 'model-remote-1',
            transcriptionCredentialId: 'credential-1',
            transcriptionLanguage: 'pt-BR',
          }),
        } as any,
        {
          transcribe: async (options: unknown) => {
            selected = options;
            return {
              transcript: 'texto',
              segments: [],
              language: 'pt',
              durationSeconds: null,
            };
          },
        } as any,
        fakeDataSource as any,
      );
      (service as any).prepareAudioForWhisper = () => {
        throw new Error('must not use ffmpeg');
      };
      const result = await service.transcribeAudio({ path });
      expect(result.model).toBe('whisper-1');
      expect(result.transcript).toBe('texto');
      expect(selected).toEqual({
        path,
        modelId: 'model-remote-1',
        providerId: 'provider-openai',
        credentialId: 'credential-1',
        model: 'whisper-1',
        language: 'pt',
      });
      await expect(service.transcribeAudio({ path, model: 'tiny' })).rejects.toThrow('must not use ffmpeg');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('routes a whisper-local catalog model to the local Whisper runtime', async () => {
    const fakeDataSource = {
      getRepository: () => ({
        findOne: async () => ({
          id: 'model-whisper-small',
          name: 'small',
          interactionKind: 'transcription',
          provider: {
            id: 'provider-whisper',
            name: 'whisper-local',
            baseUrl: 'local://whisper',
          },
        }),
      }),
    };
    const service = new TranscriptionService(
      { validatePath: async (p: string) => p } as any,
      {
        execute: async () => ({
          transcriptionModelId: 'model-whisper-small',
          transcriptionCredentialId: null,
          transcriptionLanguage: 'pt-BR',
        }),
      } as any,
      undefined,
      fakeDataSource as any,
    );
    const config = await service.getConfiguration();
    expect(config).toEqual({
      model: 'small',
      language: 'pt',
      backend: 'whisper-local',
    });
  });
});
