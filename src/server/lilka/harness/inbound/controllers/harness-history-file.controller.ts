import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { HistoryCaptureCredentialService } from '@/server/lilka/memories/domain/services/history-capture-credential.service';
import { HarnessCloudBundleService } from '../../application/services/harness-cloud-bundle.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Token-authenticated streaming boundary used by cloud/dedicated importers for histories kept outside runtime tar bundles. */
@Injectable()
export class HarnessHistoryFileController implements OnModuleInit {
  constructor(
    @Optional() @Inject(HttpAdapterHost) private readonly adapters: HttpAdapterHost | undefined,
    private readonly bundles: HarnessCloudBundleService,
    private readonly credentials: HistoryCaptureCredentialService,
  ) {}

  onModuleInit(): void {
    const server = this.adapters?.httpAdapter?.getInstance<FastifyInstance>();
    if (!server || typeof server.get !== 'function') return;
    server.get('/api/harness/:projectId/history', async (request, reply) => {
      if (!this.authorized(request.headers)) return reply.status(401).send({ error: 'Unauthorized' });
      const { projectId } = request.params as { projectId: string };
      if (!UUID.test(projectId)) return reply.status(400).send({ error: 'Invalid project id' });
      return reply.send({
        schemaVersion: 1,
        files: await this.bundles.projectHistoryInventory(projectId),
      });
    });
    server.get('/api/harness/:projectId/history/file', async (request, reply) => {
      if (!this.authorized(request.headers)) return reply.status(401).send({ error: 'Unauthorized' });
      const { projectId } = request.params as { projectId: string };
      const { path } = request.query as { path?: string };
      if (!UUID.test(projectId) || !path) return reply.status(400).send({ error: 'Invalid project id or history path' });
      try {
        const { entry, stream } = await this.bundles.streamProjectHistoryFile(projectId, path);
        return reply
          .header('content-type', 'text/markdown; charset=utf-8')
          .header('content-length', String(entry.bytes))
          .header('etag', `"${entry.digest}"`)
          .send(stream);
      } catch (error) {
        return reply.status(404).send({
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });
  }

  private authorized(headers: Record<string, string | string[] | undefined>): boolean {
    if (headers.origin !== undefined || headers['sec-fetch-site'] !== undefined) return false;
    const supplied = headers['x-lilka-history-token'];
    const expected = this.credentials.token;
    return (
      typeof supplied === 'string' &&
      Boolean(expected) &&
      Buffer.byteLength(supplied) === Buffer.byteLength(expected) &&
      timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
    );
  }
}
