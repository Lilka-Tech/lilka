import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { HttpException, Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { isAllowedLocalOrigin } from '@/server/shared/helpers/http/local-origin-policy';
import { AmbientEventsService } from '../../application/services/ambient-events.service';
import { AmbientSearchService } from '../../application/services/ambient-search.service';
import { AnnotatedCaptureService, type FinalizeAnnotatedCaptureInput } from '../../application/services/annotated-capture.service';
import { DictationOrchestratorService } from '../../application/services/dictation-orchestrator.service';
import { MeetingOrchestratorService } from '../../application/services/meeting-orchestrator.service';
import type { PassiveAudioObservation } from '../../domain/meetings/meeting-detector';

interface DictationAudioUploadBody {
  audioPath?: string;
  audioBase64?: string;
  extension?: string;
  durationMs?: number;
  raw?: boolean;
  autoPaste?: boolean;
  appContext?: { bundleId?: string; appName?: string; pid?: number } | null;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

@Injectable()
export class AmbientCaptureHttpController implements OnModuleInit {
  constructor(
    @Optional() @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost | undefined,
    private readonly events: AmbientEventsService,
    private readonly dictation: DictationOrchestratorService,
    private readonly captures: AnnotatedCaptureService,
    private readonly meetings: MeetingOrchestratorService,
    private readonly search: AmbientSearchService,
  ) {}

  onModuleInit(): void {
    const fastify = this.httpAdapterHost?.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify || typeof fastify.get !== 'function' || typeof fastify.post !== 'function') return;

    fastify.get('/api/ambient/meter', async (_request, reply) => {
      if (this.dictation.isDictating()) {
        return reply.status(200).send({ micRms: this.dictation.getLiveMicRms(), sourceRms: 0, elapsedMs: 0 });
      }
      const meeting = this.meetings.getStatus();
      if (meeting.active) {
        return reply.status(200).send({ micRms: meeting.micRms, sourceRms: meeting.sourceRms, elapsedMs: meeting.elapsedMs });
      }
      return reply.status(200).send({ micRms: 0, sourceRms: 0, elapsedMs: 0 });
    });

    fastify.get('/api/ambient/events', async (request, reply) => {
      const origin = typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
      const corsHeaders: Record<string, string> =
        origin && isAllowedLocalOrigin(origin)
          ? {
              'Access-Control-Allow-Origin': origin,
              'Access-Control-Allow-Credentials': 'true',
              vary: 'Origin',
            }
          : {};
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        connection: 'keep-alive',
        ...corsHeaders,
      });
      reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, timestamp: Date.now() })}\n\n`);

      const unsubscribe = this.events.subscribe((event) => {
        reply.raw.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      });

      const heartbeat = setInterval(() => {
        reply.raw.write(': keepalive\n\n');
      }, 20_000);
      heartbeat.unref?.();

      request.raw.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
      });

      return reply.hijack();
    });

    fastify.post('/api/ambient/dictation/audio', { bodyLimit: 64 * 1024 * 1024 }, async (request, reply) => {
      try {
        const outcome = await this.handleDictationAudioUpload(request.body as DictationAudioUploadBody | undefined);
        if (!outcome) return reply.status(400).send({ error: 'audioPath or audioBase64 is required' });
        return reply.status(200).send(outcome);
      } catch (error) {
        const status = error instanceof HttpException ? error.getStatus() : 500;
        const message = error instanceof Error ? error.message : 'Dictation processing failed';
        return reply.status(status).send({ error: message });
      }
    });

    fastify.post('/api/ambient/captures/finalize', { bodyLimit: 256 * 1024 * 1024 }, async (request, reply) => {
      try {
        const body = request.body as FinalizeAnnotatedCaptureInput;
        if (!body || typeof body.durationMs !== 'number') {
          return reply.status(400).send({ error: 'durationMs is required' });
        }
        const result = await this.captures.finalizeCapture(body);
        return reply.status(201).send(result);
      } catch (error) {
        return reply
          .status(error instanceof HttpException ? error.getStatus() : 500)
          .send({ error: error instanceof Error ? error.message : 'Capture finalize failed' });
      }
    });

    fastify.get('/api/ambient/captures/:id/asset/*', async (request, reply) => {
      try {
        const params = request.params as { id: string; '*': string };
        const assetPath = await this.captures.resolveSafeBundleAsset(params.id, params['*']);
        const fileStat = await stat(assetPath);
        const mime = MIME_BY_EXT[extname(assetPath).toLowerCase()] ?? 'application/octet-stream';
        reply.header('Content-Type', mime);
        reply.header('Content-Length', fileStat.size);
        reply.header('Cache-Control', 'private, max-age=300');
        reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
        return reply.send(createReadStream(assetPath));
      } catch (error) {
        return reply
          .status(error instanceof HttpException ? error.getStatus() : 500)
          .send({ error: error instanceof Error ? error.message : 'Asset lookup failed' });
      }
    });

    fastify.get('/api/ambient/search', async (request, reply) => {
      const q = (request.query as { q?: string; projectId?: string; scope?: 'all' | 'meetings' | 'captures'; limit?: string } | undefined) ?? {};
      const query = q.q?.trim() ?? '';
      if (!query) return reply.status(200).send([]);
      const hits = await this.search.search({
        query,
        projectId: q.projectId || null,
        scope: q.scope,
        limit: q.limit ? Number(q.limit) : undefined,
      });
      return reply.status(200).send(hits);
    });

    fastify.post('/api/ambient/meetings/observe', async (request, reply) => {
      try {
        const body = request.body as { observations?: PassiveAudioObservation[] };
        const result = await this.meetings.observePassiveActivity(Array.isArray(body?.observations) ? body.observations : []);
        return reply.status(200).send(result);
      } catch (error) {
        return reply
          .status(error instanceof HttpException ? error.getStatus() : 500)
          .send({ error: error instanceof Error ? error.message : 'Observation failed' });
      }
    });
  }

  private handleDictationAudioUpload(body: DictationAudioUploadBody | undefined) {
    if (!body) return Promise.resolve(null);
    const durationMs = body.durationMs ?? 0;
    const autoPaste = body.autoPaste ?? true;
    if (body.audioPath) {
      return this.dictation.processDictationAudio({
        audioPath: body.audioPath,
        durationMs,
        raw: body.raw,
        autoPaste,
        appContext: body.appContext ?? null,
        deleteAudioAfter: true,
      });
    }
    if (!body.audioBase64) return null;
    return this.dictation.processUploadedAudioBuffer(Buffer.from(body.audioBase64, 'base64'), {
      extension: body.extension ?? '.wav',
      durationMs,
      raw: body.raw,
      autoPaste,
    });
  }
}
