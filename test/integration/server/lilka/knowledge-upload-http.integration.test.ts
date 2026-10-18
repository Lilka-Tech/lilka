import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';

process.env.LILKA_KNOWLEDGE_MAX_SOURCE_BYTES = '1024';
const { KnowledgeUploadController } = await import('@/server/lilka/knowledge-labs/inbound/controllers/knowledge-upload.controller');
const projectId = '00000000-0000-4000-8000-000000000001';
const labId = '00000000-0000-4000-8000-000000000002';
const server = Fastify();
let directory: string;
let outside: string;
let base: string;
let persisted = 0;
let failPersistence = false;
let uploadPrincipal = { id: 'local-owner', offline: true };
let projectOwner: string | null = null;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'lilka-knowledge-http-'));
  outside = await mkdtemp(join(tmpdir(), 'lilka-knowledge-http-outside-'));
  server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
  const controller = new KnowledgeUploadController(
    { httpAdapter: { getInstance: () => server } } as never,
    { query: async () => [{ localFolderPath: directory, ownerId: projectOwner }] } as never,
    {
      assertLabInProject: async (lab: string, project: string) => {
        if (lab !== labId || project !== projectId) throw Object.assign(new Error('Lab is outside project'), { statusCode: 403 });
      },
    } as never,
    {
      execute: async (input: { name: string }) => {
        if (failPersistence) throw new Error('Database unavailable');
        persisted++;
        return { id: 'source', name: input.name, status: 'pending' };
      },
    } as never,
    { capturePrincipal: async () => uploadPrincipal } as never,
  );
  controller.onModuleInit();
  base = await server.listen({ host: '127.0.0.1', port: 0 });
});
afterAll(async () => {
  await server.close();
  await Promise.all([directory, outside].filter(Boolean).map((path) => rm(path, { recursive: true, force: true })));
  delete process.env.LILKA_KNOWLEDGE_MAX_SOURCE_BYTES;
});
async function upload(filename: string, body: string, project = projectId) {
  return fetch(`${base}/api/knowledge/projects/${project}/labs/${labId}/upload?filename=${filename}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body,
  });
}
test('actual HTTP enforces type/size/scope and cleans failed writes without modifying a valid file', async () => {
  const expectedBytes = Buffer.from('HTTP_VALID_7391 á🧪'.padEnd(576, 'x'));
  const valid = await upload('notes.txt', expectedBytes.toString());
  expect(valid.status).toBe(201);
  const uploadDir = join(directory, '.agents', 'knowledge', 'uploads', labId);
  const files = await readdir(uploadDir);
  expect(files).toHaveLength(1);
  expect(await readFile(join(uploadDir, files[0]!))).toEqual(expectedBytes);
  for (const [filename, body] of [
    ['fake.pdf', 'ordinary text'],
    ['payload.exe', 'ordinary text'],
    ['empty.txt', ''],
    ['large.txt', 'x'.repeat(2048)],
  ]) {
    const result = await upload(filename, body);
    expect([413, 422]).toContain(result.status);
    await result.text();
    expect(await readdir(uploadDir)).toEqual(files);
  }
  const cross = await upload('cross.txt', 'foreign', '00000000-0000-4000-8000-000000000003');
  expect(cross.status).toBe(403);
  await cross.text();
  failPersistence = true;
  const failed = await upload('rollback.txt', 'valid');
  expect(failed.status).toBe(422);
  const failure = await failed.text();
  expect(failure).toContain('Unable to store this source');
  expect(failure).not.toContain('Database unavailable');
  expect(await readdir(uploadDir)).toEqual(files);
  expect(persisted).toBe(1);
  await valid.text();
});
test('ownership is enforced even when upload retry header is omitted', async () => {
  projectOwner = 'another-account';
  uploadPrincipal = { id: 'active-account', offline: false };
  const response = await upload('unauthorized.txt', 'must never be published');
  expect(response.status).toBe(403);
  expect(persisted).toBe(1);
  projectOwner = null;
  uploadPrincipal = { id: 'local-owner', offline: true };
});
test('actual HTTP rejects a symlink outside the configured project without writing outside', async () => {
  await rm(join(directory, '.agents'), { recursive: true, force: true });
  await symlink(outside, join(directory, '.agents'));
  const result = await upload('outside.txt', 'must not be written');
  expect(result.status).toBe(403);
  await result.text();
  expect(await readdir(outside)).toEqual([]);
  expect(persisted).toBe(1);
});
