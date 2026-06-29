import { randomUUID } from 'node:crypto';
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
      const { projectId, filename: rawFilename } = request.params as { projectId: string; filename: string };
      const filename = decodeURIComponent(rawFilename);

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const safeFilenameRegex = /^[0-9a-f-]+\.webm$/i;
      if (!uuidRegex.test(projectId) || !safeFilenameRegex.test(filename)) {
        return reply.status(400).send({ error: 'Invalid parameters' });
      }

      const baseDir = path.resolve(path.join(os.homedir(), '.lilka', 'recordings'));
      const filePath = path.resolve(baseDir, projectId, filename);
      if (!filePath.startsWith(`${baseDir}${path.sep}`)) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      try {
        const stat = await fs.stat(filePath);
        const total = stat.size;
        const range = request.headers.range;

        reply.header('Accept-Ranges', 'bytes');
        reply.header('Content-Type', 'video/webm');
        reply.header('Cache-Control', 'private, max-age=3600');

        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!match) {
            return reply.status(416).send({ error: 'Invalid range' });
          }

          const start = match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match[2] ? Number.parseInt(match[2], 10) : total - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
            return reply.status(416).header('Content-Range', `bytes */${total}`).send({ error: 'Range not satisfiable' });
          }

          const chunkSize = end - start + 1;
          const handle = await fs.open(filePath, 'r');
          try {
            const buffer = Buffer.alloc(chunkSize);
            await handle.read(buffer, 0, chunkSize, start);
            reply
              .status(206)
              .header('Content-Range', `bytes ${start}-${end}/${total}`)
              .header('Content-Length', chunkSize)
              .send(buffer);
          } finally {
            await handle.close();
          }
          return;
        }

        reply.header('Content-Length', total);
        const buffer = await fs.readFile(filePath);
        reply.send(buffer);
      } catch {
        reply.status(404).send({ error: 'Not found' });
      }
    });
  }
}
