import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';

@Injectable()
export class RecordingFileServer implements OnModuleInit {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  onModuleInit() {
    const fastify = this.httpAdapterHost.httpAdapter.getInstance<FastifyInstance>();

    fastify.get('/api/recordings/:projectId/:filename', async (request, reply) => {
      const { projectId, filename } = request.params as { projectId: string; filename: string };

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const safeFilenameRegex = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/;
      if (!uuidRegex.test(projectId) || !safeFilenameRegex.test(filename)) {
        return reply.status(400).send({ error: 'Invalid parameters' });
      }

      const baseDir = path.join(os.homedir(), '.lilka', 'recordings');
      const filePath = path.resolve(baseDir, projectId, filename);
      if (!filePath.startsWith(baseDir)) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      try {
        const stat = await fs.stat(filePath);
        const buffer = await fs.readFile(filePath);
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
              return reply.send(buffer.subarray(start, end + 1));
            }
          }
        }

        reply.header('Content-Length', stat.size);
        return reply.send(buffer);
      } catch {
        return reply.status(404).send({ error: 'Not found' });
      }
    });
  }
}
