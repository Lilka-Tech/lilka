import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';

export const MAX_CHAT_ATTACHMENT_BYTES = 20 * 1024 * 1024;

@Injectable()
export class ChatAttachmentController implements OnModuleInit {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const fastify = this.httpAdapterHost.httpAdapter.getInstance<FastifyInstance>();
    if (typeof fastify.hasContentTypeParser !== 'function') return;
    if (!fastify.hasContentTypeParser('application/octet-stream')) {
      fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    }
    fastify.post('/api/chat-attachments', { bodyLimit: MAX_CHAT_ATTACHMENT_BYTES }, async (request, reply) => {
      if (!Buffer.isBuffer(request.body) || request.body.length === 0) return reply.status(400).send({ error: 'Expected file bytes' });
      const name = basename(String((request.query as { name?: string }).name || 'attachment'))
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(-180);
      const directory = join(resolveLilkaDataDirectory(), 'chat-attachments');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const path = join(directory, `${randomUUID()}-${name}`);
      await writeFile(path, request.body, { mode: 0o600, flag: 'wx' });
      return reply.status(201).send({ path });
    });
  }
}
