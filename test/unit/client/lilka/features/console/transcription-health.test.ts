import { expect, it } from 'bun:test';
import { queryTranscriptionHealth } from '@/client/lilka/features/console/views/SettingsView/tabs/transcription-health';

for (const ffmpeg of [false, true])
  for (const whisper of [false, true]) {
    it(`preserves observed dependencies ${ffmpeg}/${whisper}`, async () => {
      expect(
        await queryTranscriptionHealth('http://127.0.0.1:4343/api/audio-prompts/health', new AbortController().signal, (async () =>
          Response.json({ ffmpeg, whisper })) as typeof fetch),
      ).toEqual({ ffmpeg, whisper });
    });
  }
it('does not misclassify unreachable, HTTP errors or malformed responses as missing dependencies', async () => {
  for (const request of [
    async () => {
      throw new TypeError('network');
    },
    async () => new Response('', { status: 503 }),
    async () => Response.json({ error: 'offline' }),
  ]) {
    await expect(queryTranscriptionHealth('http://127.0.0.1/health', new AbortController().signal, request as typeof fetch)).rejects.toThrow();
  }
});
