import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MimeHelper } from '@/server/shared/helpers/mime.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

interface WorkspaceAssetQuery {
  path?: string;
  projectRoot?: string;
  download?: string;
}

/**
 * Streams workspace files over HTTP so heavy viewers (PDF, image, audio,
 * video, office documents) can consume a plain URL instead of base64 over
 * tRPC. Honours HTTP Range so `<video>`/`<audio>` can seek and pdf.js can
 * lazily fetch pages. Every request is validated against the project
 * workspace boundary via {@link FileValidationService} to preserve the
 * project's hard folder boundary.
 */
@Injectable()
export class WorkspaceAssetController implements OnModuleInit {
  constructor(
    @InjectPinoLogger(WorkspaceAssetController.name)
    private readonly logger: PinoLogger,
    @Optional() @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost | undefined,
    private readonly fileValidation: FileValidationService,
  ) {}

  onModuleInit() {
    const fastify = this.httpAdapterHost?.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify || typeof fastify.get !== 'function') return;

    fastify.get('/api/workspace-asset', async (request, reply) => {
      const { path: rawPath, projectRoot, download } = request.query as WorkspaceAssetQuery;

      if (!rawPath) {
        return reply.status(400).send({ error: 'Missing required query parameter "path"' });
      }

      let validatedPath: string;
      try {
        validatedPath = await this.fileValidation.validatePath(rawPath, projectRoot || undefined);
      } catch (error) {
        this.logger.warn(`Rejected workspace asset request: ${error instanceof Error ? error.message : String(error)}`);
        return reply.status(403).send({ error: 'Path is outside the workspace boundary or invalid' });
      }

      let fileStat: Awaited<ReturnType<typeof stat>>;
      try {
        fileStat = await stat(validatedPath);
      } catch {
        return reply.status(404).send({ error: 'Not found' });
      }

      if (!fileStat.isFile()) {
        return reply.status(400).send({ error: 'Requested path is not a file' });
      }

      const mimeType = MimeHelper.resolve(extname(validatedPath).toLowerCase());
      reply.header('Content-Type', mimeType);
      reply.header('Accept-Ranges', 'bytes');
      reply.header('Cache-Control', 'no-cache');
      if (download === '1') {
        const filename = validatedPath.slice(validatedPath.lastIndexOf('/') + 1);
        reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
      }

      const range = request.headers.range;
      if (range) {
        const match = /bytes=(\d*)-(\d*)/.exec(range);
        if (match) {
          const start = match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match[2] ? Number.parseInt(match[2], 10) : fileStat.size - 1;
          if (Number.isFinite(start) && Number.isFinite(end) && start <= end && end < fileStat.size) {
            reply.status(206);
            reply.header('Content-Range', `bytes ${start}-${end}/${fileStat.size}`);
            reply.header('Content-Length', end - start + 1);
            return reply.send(createReadStream(validatedPath, { start, end }));
          }
        }
      }

      reply.header('Content-Length', fileStat.size);
      return reply.send(createReadStream(validatedPath));
    });

    this.logger.info('Workspace asset route registered at GET /api/workspace-asset');
  }
}
