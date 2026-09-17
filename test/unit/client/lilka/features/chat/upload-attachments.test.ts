import { expect, it } from 'bun:test';
import { uploadAttachments } from '@/client/lilka/features/chat/uploadAttachments';

it('uploads browser file bytes before sending the server attachment path', async () => {
  const original = globalThis.fetch;
  const file = new File(['image-bytes'], 'screenshot.png', { type: 'image/png' });
  let uploaded: BodyInit | null | undefined;
  globalThis.fetch = (async (_url, init) => {
    uploaded = init?.body;
    return Response.json({ path: '/tmp/stored.png' }, { status: 201 });
  }) as typeof fetch;
  try {
    const [attachment] = await uploadAttachments([{ id: 'image', name: file.name, size: file.size, extension: 'png', file }]);
    expect(uploaded).toBe(file);
    expect(attachment.path).toBe('/tmp/stored.png');
  } finally {
    globalThis.fetch = original;
  }
});

it('reports a failed upload instead of sending a metadata-only attachment', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response('', { status: 413 })) as typeof fetch;
  try {
    await expect(uploadAttachments([{ id: 'large', name: 'large.png', extension: 'png', size: 1, file: new File(['x'], 'large.png') }])).rejects.toThrow('413');
  } finally {
    globalThis.fetch = original;
  }
});
