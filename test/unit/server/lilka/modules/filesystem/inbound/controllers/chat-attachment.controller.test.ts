import { expect, it } from 'bun:test';
import { readFile, rm } from 'node:fs/promises';
import Fastify from 'fastify';
import { ChatAttachmentController, MAX_CHAT_ATTACHMENT_BYTES } from '@/server/lilka/filesystem/inbound/controllers/chat-attachment.controller';

it('persists exact file bytes, rejects empty and oversized uploads', async () => {
  const server = Fastify();
  new ChatAttachmentController({ httpAdapter: { getInstance: () => server } } as any).onModuleInit();
  let path: string | undefined;
  try {
    const payload = Buffer.from('known image bytes');
    const response = await server.inject({
      method: 'POST',
      url: '/api/chat-attachments?name=screen.png',
      headers: { 'content-type': 'application/octet-stream' },
      payload,
    });
    expect(response.statusCode).toBe(201);
    path = response.json().path;
    expect(path).toEndWith('-screen.png');
    expect(await readFile(path!)).toEqual(payload);
    const empty = await server.inject({
      method: 'POST',
      url: '/api/chat-attachments',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.alloc(0),
    });
    expect(empty.statusCode).toBe(400);
    const large = await server.inject({
      method: 'POST',
      url: '/api/chat-attachments',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.alloc(MAX_CHAT_ATTACHMENT_BYTES + 1),
    });
    expect(large.statusCode).toBe(413);
  } finally {
    if (path) await rm(path, { force: true });
    await server.close();
  }
});
