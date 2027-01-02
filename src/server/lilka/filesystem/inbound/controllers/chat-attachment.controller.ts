import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Readable } from 'node:stream';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';

export const MAX_CHAT_ATTACHMENT_BYTES = 20 * 1024 * 1024;

function validateAttachmentBuffer(body: Buffer, maxBytes: number): Buffer | 'too-large' | null {
  if (body.length === 0) return null;
  return body.length > maxBytes ? 'too-large' : body;
}

function appendBoundedChunk(chunks: Buffer[], chunk: Buffer | string, total: number, maxBytes: number): number {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  const nextTotal = total + buf.length;
  if (nextTotal <= maxBytes) chunks.push(buf);
  return nextTotal;
}

function readBoundedStream(stream: Readable, maxBytes: number): Promise<Buffer | 'too-large' | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const onData = (chunk: Buffer | string) => {
      total = appendBoundedChunk(chunks, chunk, total, maxBytes);
      if (total <= maxBytes) return;
      stream.off('data', onData);
      stream.off('error', reject);
      stream.on('error', () => {});
      stream.destroy();
      resolve('too-large');
    };
    stream.on('data', onData);
    stream.once('end', () => resolve(total > maxBytes ? 'too-large' : validateAttachmentBuffer(Buffer.concat(chunks, total), maxBytes)));
    stream.once('error', reject);
  });
}

function readBoundedAttachmentBody(body: unknown, maxBytes: number): Promise<Buffer | 'too-large' | null> {
  if (Buffer.isBuffer(body)) return Promise.resolve(validateAttachmentBuffer(body, maxBytes));
  return body && typeof (body as Readable).on === 'function' ? readBoundedStream(body as Readable, maxBytes) : Promise.resolve(null);
}

@Injectable()
export class ChatAttachmentController implements OnModuleInit {
  constructor(@Optional() @Inject(HttpAdapterHost) private readonly httpAdapterHost?: HttpAdapterHost) {}

  onModuleInit(): void {
    const fastify = this.httpAdapterHost?.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify || typeof fastify.hasContentTypeParser !== 'function') return;
    if (!fastify.hasContentTypeParser('application/octet-stream')) {
      fastify.addContentTypeParser('application/octet-stream', (_request, payload, done) => done(null, payload));
    }
    fastify.post('/api/chat-attachments', { bodyLimit: MAX_CHAT_ATTACHMENT_BYTES }, async (request, reply) => {
      const payload = await readBoundedAttachmentBody(request.body, MAX_CHAT_ATTACHMENT_BYTES);
      if (payload === 'too-large') return reply.status(413).send({ error: 'Attachment exceeds size limit' });
      if (!payload) return reply.status(400).send({ error: 'Expected file bytes' });
      const name = basename(String((request.query as { name?: string }).name || 'attachment'))
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(-180);
      const directory = join(resolveLilkaDataDirectory(), 'chat-attachments');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const path = join(directory, `${randomUUID()}-${name}`);
      await writeFile(path, payload, { mode: 0o600, flag: 'wx' });
      return reply.status(201).send({ path });
    });
  }
}
