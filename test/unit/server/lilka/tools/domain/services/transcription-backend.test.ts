import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';

describe('Transcription backend routing', () => {
  it('uses remote settings and bypasses Whisper and ffmpeg for audio', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'transcription-routing-'));
    try {
      const path = join(directory, 'prompt.webm');
      await writeFile(path, 'audio');
      let selected: unknown;
      const service = new TranscriptionService(
        { validatePath: async () => path } as any,
        {
          execute: async () => ({
            transcriptionBackend: 'openai-compatible',
            transcriptionProviderId: 'provider',
            transcriptionCredentialId: 'credential',
            transcriptionModel: 'remote-model',
            transcriptionLanguage: 'pt-BR',
          }),
        } as any,
        {
          transcribe: async (options: unknown) => {
            selected = options;
            return { transcript: 'texto', segments: [], language: 'pt', durationSeconds: null };
          },
        } as any,
      );
      (service as any).prepareAudioForWhisper = () => {
        throw new Error('must not use ffmpeg');
      };
      const result = await service.transcribeAudio({ path });
      expect(result.model).toBe('remote-model');
      expect(result.transcript).toBe('texto');
      expect(selected).toEqual({ path, providerId: 'provider', credentialId: 'credential', model: 'remote-model', language: 'pt' });
      await expect(service.transcribeAudio({ path, model: 'tiny' })).rejects.toThrow('must not use ffmpeg');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
