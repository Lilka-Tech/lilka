import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { RemoteTranscriptionService } from '@/server/lilka/tools/application/services/remote-transcription.service';

let server: Server | undefined;
let directory: string;
afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
  if (directory) await rm(directory, { recursive: true, force: true });
});
async function fixture(status = 200, body = JSON.stringify({ text: ' Olá mundo ' })) {
  let received = { url: '', authorization: '', body: '' };
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    received = { url: request.url!, authorization: request.headers.authorization!, body: Buffer.concat(chunks).toString() };
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  directory = await mkdtemp(join(tmpdir(), 'remote-transcription-test-'));
  const path = join(directory, 'input.webm');
  await writeFile(path, 'fixture audio bytes');
  const provider = {
    id: 'provider',
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    credentials: [{ id: 'selected', name: 'Selected', apiKey: 'secret-key' }],
    configurationRequired: false,
  };
  const service = new RemoteTranscriptionService({ findById: async () => provider } as unknown as ProvidersRepository);
  return { service, path, provider, received: () => received };
}
describe('remote transcription', () => {
  it('posts original audio, selected credential, model and language without local tools', async () => {
    const f = await fixture();
    const result = await f.service.transcribe({
      path: f.path,
      providerId: 'provider',
      credentialId: 'selected',
      model: 'custom-transcription-2026',
      language: 'pt',
    });
    expect(result.transcript).toBe('Olá mundo');
    expect(result.segments).toEqual([]);
    expect(f.received().url).toBe('/v1/audio/transcriptions');
    expect(f.received().authorization).toBe('Bearer secret-key');
    expect(f.received().body).toContain('custom-transcription-2026');
    expect(f.received().body).toContain('fixture audio bytes');
    expect(f.received().body).toContain('name="language"');
  });
  it('rejects missing explicit credentials without falling back', async () => {
    const f = await fixture();
    await expect(f.service.transcribe({ path: f.path, providerId: 'provider', credentialId: 'removed', model: 'whisper-1' })).rejects.toThrow(
      'no longer exists',
    );
    await expect(f.service.transcribe({ path: f.path, providerId: 'provider', model: 'whisper-1' })).rejects.toThrow('explicit');
    expect(f.received().body).toBe('');
  });
  it('reports status without exposing provider response or secrets', async () => {
    const f = await fixture(401, 'secret-key internal private response');
    try {
      await f.service.transcribe({ path: f.path, providerId: 'provider', credentialId: 'selected', model: 'whisper-1' });
      throw new Error('expected failure');
    } catch (error) {
      expect(String(error)).toContain('HTTP 401');
      expect(String(error)).not.toContain('secret-key');
      expect(String(error)).not.toContain('private response');
    }
  });
  it('rejects invalid responses and unsupported formats', async () => {
    const f = await fixture(200, '{"error":"secret-key"}');
    await expect(f.service.transcribe({ path: f.path, providerId: 'provider', credentialId: 'selected', model: 'whisper-1' })).rejects.toThrow(
      'could not complete',
    );
    const path = join(directory, 'input.exe');
    await writeFile(path, 'audio');
    await expect(f.service.transcribe({ path, providerId: 'provider', credentialId: 'selected', model: 'whisper-1' })).rejects.toThrow('Unsupported');
  });
});
