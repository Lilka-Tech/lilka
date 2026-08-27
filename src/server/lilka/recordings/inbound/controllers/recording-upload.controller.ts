import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { CreateRecordingUseCase } from '../../domain/use-cases/create-recording.use-case';
import { toRecordingResponse } from '../dtos/recording.dto';

const execFileAsync = promisify(execFile);
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeFilenameRegex = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/;
const recordingBaseDir = path.join(os.homedir(), '.lilka', 'recordings');
type RecordingSourcePayload = { type: string; label: string };
type ExtractedFramePayload = { path: string; name: string; mimeType: 'image/jpeg'; size: number };
type ExtractedAudioPayload = {
  path: string;
  name: string;
  mimeType: 'audio/mpeg';
  size: number;
  transcript: string | null;
  transcriptStatus: 'completed' | 'no-openai-provider' | 'failed';
  transcriptError?: string;
};

function resolveRecordingPath(projectId: string, filename: string): string | null {
  if (!uuidRegex.test(projectId) || !safeFilenameRegex.test(filename)) return null;
  const filePath = path.resolve(recordingBaseDir, projectId, filename);
  if (!filePath.startsWith(`${recordingBaseDir}${path.sep}`)) return null;
  return filePath;
}

function isRecordingSourcePayload(value: unknown): value is RecordingSourcePayload {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.type === 'string' && typeof record.label === 'string';
}

@Injectable()
export class RecordingFileServer implements OnModuleInit {
  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly createRecordingUseCase: CreateRecordingUseCase,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  onModuleInit() {
    const fastify = this.httpAdapterHost.httpAdapter.getInstance<FastifyInstance>();

    if (!fastify.hasContentTypeParser('application/octet-stream')) {
      fastify.addContentTypeParser('application/octet-stream', (_request, payload, done) => {
        done(null, payload);
      });
    }

    fastify.post(
      '/api/recordings/upload/:projectId',
      {
        bodyLimit: 10 * 1024 * 1024 * 1024, // 10 GB
      },
      async (request, reply) => {
        const { projectId } = request.params as { projectId: string };
        const {
          name,
          durationMs: durationMsStr,
          sources: sourcesJson,
        } = request.query as {
          name?: string;
          durationMs?: string;
          sources?: string;
        };

        if (!projectId || !name || !durationMsStr) {
          return reply.status(400).send({ error: 'Missing required parameters (name, durationMs)' });
        }

        const durationMs = Number.parseInt(durationMsStr, 10);
        if (Number.isNaN(durationMs)) {
          return reply.status(400).send({ error: 'durationMs must be a number' });
        }

        let sources: RecordingSourcePayload[] | null = null;
        if (sourcesJson) {
          try {
            const parsed = JSON.parse(sourcesJson);
            sources = Array.isArray(parsed) ? parsed.filter(isRecordingSourcePayload) : null;
          } catch {
            return reply.status(400).send({ error: 'sources must be valid JSON' });
          }
        }

        try {
          const recording = await this.createRecordingUseCase.executeWithStream(projectId, name, durationMs, sources, request.body as Readable);

          return reply.status(201).send(toRecordingResponse(recording));
        } catch (err) {
          return reply.status(500).send({ error: err instanceof Error ? err.message : 'Upload failed' });
        }
      },
    );

    fastify.post('/api/recordings/:projectId/:filename/frames', async (request, reply) => {
      const { projectId, filename } = request.params as { projectId: string; filename: string };

      const filePath = resolveRecordingPath(projectId, filename);
      if (!filePath) {
        return reply.status(400).send({ error: 'Invalid parameters' });
      }

      try {
        await fs.stat(filePath);
        const outputDir = path.join(recordingBaseDir, projectId, '.frames', path.basename(filename, path.extname(filename)));
        await fs.rm(outputDir, { recursive: true, force: true });
        await fs.mkdir(outputDir, { recursive: true });

        const outputPattern = path.join(outputDir, 'frame-%02d.jpg');
        const scaleFilter = 'scale=1280:-2:force_original_aspect_ratio=decrease';
        await execFileAsync(
          'ffmpeg',
          ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-vf', `fps=1/3,${scaleFilter}`, '-frames:v', '6', '-q:v', '3', outputPattern],
          {
            timeout: 60_000,
          },
        );

        let files = (await fs.readdir(outputDir)).filter((name) => /^frame-\d+\.jpg$/.test(name)).sort();
        if (files.length === 0) {
          await execFileAsync(
            'ffmpeg',
            ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '0', '-i', filePath, '-frames:v', '1', '-vf', scaleFilter, '-q:v', '3', outputPattern],
            {
              timeout: 60_000,
            },
          );
          files = (await fs.readdir(outputDir)).filter((name) => /^frame-\d+\.jpg$/.test(name)).sort();
        }

        const frames = await Promise.all(files.slice(0, 6).map((name) => this.toFramePayload(outputDir, name)));

        if (frames.length === 0) {
          return reply.status(422).send({ error: 'No frames could be extracted from this recording' });
        }

        const audio = await this.extractAudioContext(filePath, outputDir);

        return reply.send({ frames, audio });
      } catch (err) {
        return reply.status(500).send({ error: err instanceof Error ? err.message : 'Frame extraction failed' });
      }
    });

    fastify.get('/api/recordings/:projectId/:filename', async (request, reply) => {
      const { projectId, filename } = request.params as { projectId: string; filename: string };

      const filePath = resolveRecordingPath(projectId, filename);
      if (!filePath) {
        return reply.status(400).send({ error: 'Invalid parameters' });
      }

      try {
        const stat = await fs.stat(filePath);
        reply.header('Content-Type', 'video/webm');
        reply.header('Accept-Ranges', 'bytes');

        // Honour HTTP Range so <video> can seek and Chromium can stream reliably.
        const range = request.headers.range;
        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range);
          if (match) {
            const start = match[1] ? Number.parseInt(match[1], 10) : 0;
            const end = match[2] ? Number.parseInt(match[2], 10) : stat.size - 1;
            if (Number.isFinite(start) && start <= end && end < stat.size) {
              reply.status(206);
              reply.header('Content-Range', `bytes ${start}-${end}/${stat.size}`);
              reply.header('Content-Length', end - start + 1);
              return reply.send(createReadStream(filePath, { start, end }));
            }
          }
        }

        reply.header('Content-Length', stat.size);
        return reply.send(createReadStream(filePath));
      } catch {
        return reply.status(404).send({ error: 'Not found' });
      }
    });
  }

  private async toFramePayload(outputDir: string, name: string): Promise<ExtractedFramePayload> {
    const framePath = path.join(outputDir, name);
    const stat = await fs.stat(framePath);
    return { path: framePath, name, mimeType: 'image/jpeg', size: stat.size };
  }

  private async extractAudioContext(filePath: string, outputDir: string): Promise<ExtractedAudioPayload | null> {
    const hasAudio = await this.hasAudioStream(filePath);
    if (!hasAudio) return null;

    const audioPath = path.join(outputDir, 'audio.mp3');
    await execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', audioPath], {
      timeout: 60_000,
    });

    const stat = await fs.stat(audioPath);
    const transcriptResult = await this.transcribeAudio(audioPath);
    return {
      path: audioPath,
      name: 'audio.mp3',
      mimeType: 'audio/mpeg',
      size: stat.size,
      transcript: transcriptResult.text,
      transcriptStatus: transcriptResult.status,
      ...(transcriptResult.error ? { transcriptError: transcriptResult.error } : {}),
    };
  }

  private async hasAudioStream(filePath: string): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', filePath],
        {
          timeout: 15_000,
        },
      );
      return stdout.trim().length > 0;
    } catch {
      return false;
    }
  }

  private async transcribeAudio(audioPath: string): Promise<{ status: ExtractedAudioPayload['transcriptStatus']; text: string | null; error?: string }> {
    const providers = await this.providersRepository.findAll().catch(() => []);
    const openaiProvider = providers.find((provider) => String(provider.name).toLowerCase() === ProviderName.OPENAI && provider.apiKey);
    if (!openaiProvider?.apiKey) return { status: 'no-openai-provider', text: null };

    try {
      const audioBuffer = await fs.readFile(audioPath);
      const form = new FormData();
      form.append('model', 'whisper-1');
      form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: 'audio/mpeg' }), 'audio.mp3');

      const baseUrl = openaiProvider.baseUrl?.replace(/\/$/, '') || 'https://api.openai.com/v1';
      const response = await fetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${openaiProvider.apiKey}` },
        body: form,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        return { status: 'failed', text: null, error: body || `OpenAI transcription failed with status ${response.status}` };
      }

      const body = (await response.json()) as { text?: string };
      return { status: 'completed', text: body.text?.trim() || null };
    } catch (error) {
      return { status: 'failed', text: null, error: error instanceof Error ? error.message : 'Audio transcription failed' };
    }
  }
}
