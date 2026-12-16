import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';

test('model HTTP routes require explicit consent, reject arbitrary model, and expose public metadata only', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'voice-http-'));
  const prior = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  const { AudioPromptController } = await import('@/server/lilka/tools/inbound/controllers/audio-prompt.controller');
  const app = Fastify();
  let starts = 0;
  let cancels = 0;
  const models = {
    list: async () => [{ model: 'tiny', available: false }],
    start: async (model: string) => {
      if (model !== 'tiny') throw new Error('Unsupported');
      starts++;
    },
    cancel: (model: string) => {
      if (model !== 'tiny') throw new Error('Unsupported');
      cancels++;
    },
  };
  await new AudioPromptController({ httpAdapter: { getInstance: () => app } } as never, { models } as never).onModuleInit();
  try {
    expect((await app.inject({ method: 'GET', url: '/api/audio-prompts/models' })).json()).toEqual([{ model: 'tiny', available: false }]);
    expect((await app.inject({ method: 'POST', url: '/api/audio-prompts/models/tiny/download', payload: {} })).statusCode).toBe(400);
    expect(
      (await app.inject({ method: 'POST', url: '/api/audio-prompts/models/tiny/download', payload: { confirmDownload: true, url: 'https://evil.invalid' } }))
        .statusCode,
    ).toBe(400);
    expect(starts).toBe(0);
    expect((await app.inject({ method: 'POST', url: '/api/audio-prompts/models/evil/download', payload: { confirmDownload: true } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/audio-prompts/models/tiny/download', payload: { confirmDownload: true } })).statusCode).toBe(202);
    expect(starts).toBe(1);
    expect((await app.inject({ method: 'DELETE', url: '/api/audio-prompts/models/tiny/download' })).statusCode).toBe(200);
    expect(cancels).toBe(1);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
    if (prior === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = prior;
  }
});
