import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

const audioPromptDir = join(resolveLilkaDataDirectory(), 'audio-prompts');
const maxAudioPromptBytes = 100 * 1024 * 1024;
const maxAgeMs = 24 * 60 * 60 * 1000;

function extensionForMime(mimeType: string): string {
  if (mimeType.includes('ogg')) return '.ogg';
  if (mimeType.includes('wav')) return '.wav';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return '.mp3';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return '.m4a';
  return '.webm';
}

@Injectable()
export class AudioPromptController implements OnModuleInit {
  constructor(
    @Optional() @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost | undefined,
    private readonly transcription: TranscriptionService,
  ) {}

  async onModuleInit(): Promise<void> {
    const fastify = this.httpAdapterHost?.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify) return;
    await mkdir(audioPromptDir, { recursive: true, mode: 0o700 });
    await this.cleanupExpired();

    // Module-level tests may boot Nest with the Express adapter. These routes
    // use Fastify's three-argument route API and must only be registered there.
    if (typeof fastify.hasContentTypeParser !== 'function' || typeof fastify.addContentTypeParser !== 'function') return;
    if (!fastify.hasContentTypeParser('audio/webm')) {
      fastify.addContentTypeParser(/^audio\//, (_request, payload, done) => done(null, payload));
    }

    fastify.post('/api/audio-prompts', { bodyLimit: maxAudioPromptBytes }, async (request, reply) => {
      const mimeType =
        String(request.headers['content-type'] ?? 'audio/webm')
          .split(';')[0]
          ?.trim() || 'audio/webm';
      if (!mimeType.startsWith('audio/')) return reply.status(415).send({ error: 'Expected an audio content type' });

      const fileName = `${randomUUID()}${extensionForMime(mimeType)}`;
      const filePath = join(audioPromptDir, fileName);
      try {
        await pipeline(request.body as Readable, createWriteStream(filePath, { mode: 0o600 }));
        const fileStat = await stat(filePath);
        if (fileStat.size === 0) throw new Error('A gravação está vazia.');

        const transcribe = String((request.query as { transcribe?: string }).transcribe ?? '') === 'true';
        const result = transcribe ? await this.transcription.transcribeAudio({ path: filePath }) : null;
        return reply.status(201).send({
          id: fileName.slice(0, -extname(fileName).length),
          path: filePath,
          name: `prompt-${fileName}`,
          mimeType,
          size: fileStat.size,
          transcript: result?.transcript ?? null,
          model: result?.model ?? null,
          language: result?.language ?? null,
          durationSeconds: result?.durationSeconds ?? null,
          previewUrl: `/api/audio-prompts/${fileName}`,
        });
      } catch (error) {
        await rm(filePath, { force: true }).catch(() => undefined);
        return reply.status(422).send({ error: error instanceof Error ? error.message : 'Não foi possível processar a gravação.' });
      }
    });

    fastify.get('/api/audio-prompts/models', async () => this.transcription.models.list());
    fastify.post<{ Params: { model: string }; Body: { confirmDownload?: boolean } }>('/api/audio-prompts/models/:model/download', async (request, reply) => {
      if (request.body?.confirmDownload !== true || Object.keys(request.body).some((key) => key !== 'confirmDownload'))
        return reply.status(400).send({ error: 'Explicit download confirmation is required' });
      try {
        await this.transcription.models.start(request.params.model);
        return reply.status(202).send({ accepted: true });
      } catch {
        return reply.status(400).send({ error: 'Unsupported Whisper model' });
      }
    });
    fastify.delete<{ Params: { model: string } }>('/api/audio-prompts/models/:model/download', async (request, reply) => {
      try {
        this.transcription.models.cancel(request.params.model);
        return { cancelled: true };
      } catch {
        return reply.status(400).send({ error: 'Unsupported Whisper model' });
      }
    });

    fastify.get('/api/audio-prompts/health', async () => this.transcription.prerequisites());
    fastify.get('/api/audio-prompts/:fileName', async (request, reply) => {
      const { fileName } = request.params as { fileName: string };
      if (!/^[0-9a-f-]{36}\.(webm|ogg|wav|mp3|m4a)$/i.test(fileName)) return reply.status(400).send({ error: 'Invalid audio prompt' });
      const filePath = join(audioPromptDir, fileName);
      const fileStat = await stat(filePath).catch(() => null);
      if (!fileStat?.isFile()) return reply.status(404).send({ error: 'Audio prompt not found' });
      reply.header('content-type', fileName.endsWith('.webm') ? 'audio/webm' : 'application/octet-stream');
      reply.header('content-length', fileStat.size);
      return reply.send(createReadStream(filePath));
    });
  }

  private async cleanupExpired(): Promise<void> {
    const now = Date.now();
    for (const name of await readdir(audioPromptDir).catch(() => [] as string[])) {
      const path = join(audioPromptDir, name);
      const fileStat = await stat(path).catch(() => null);
      if (fileStat?.isFile() && now - fileStat.mtimeMs > maxAgeMs) await rm(path, { force: true }).catch(() => undefined);
    }
  }
}
