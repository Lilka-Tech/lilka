import { afterAll, beforeAll, expect, test } from 'bun:test';
import { DataSource } from 'typeorm';
import { mkdtempSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';
import { KnowledgeUploadAttemptService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-upload-attempt.service';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';

const dbDirectory = mkdtempSync(join(tmpdir(), 'lilka-upload-retry-db-'));
const db = createLilkaSqliteDataSource();
db.setOptions({ database: join(dbDirectory, 'test.sqlite') });
let directory: string;
let fail = false;
let principal = 'local-owner';
const labId = randomUUID();
const service = new KnowledgeUploadAttemptService(
  db,
  { execute: async () => ({ id: principal, activeAccountId: null }) } as never,
  {
    execute: async (input: object) => {
      const source = await db.getRepository(KnowledgeSourceEntity).save({ ...input, status: 'pending' } as never);
      if (fail) throw new Error('simulated persistence failure after insertion');
      return source;
    },
  } as never,
);
beforeAll(async () => {
  await db.initialize();
  await db.query('PRAGMA foreign_keys=OFF');
  directory = await mkdtemp(join(tmpdir(), 'lilka-upload-retry-'));
});
afterAll(async () => {
  await db.destroy();
  await rm(directory, { recursive: true, force: true });
  await rm(dbDirectory, { recursive: true, force: true });
});
async function upload(id: string, bytes = 'same bytes', scope = labId) {
  const temporaryPath = join(directory, `${randomUUID()}.partial`);
  await writeFile(temporaryPath, bytes);
  try {
    return await service.publish({
      attemptId: id,
      principal: await service.capturePrincipal(),
      projectId: randomUUID() as never,
      labId: scope as never,
      originalName: 'notes.txt',
      safeName: 'notes.txt',
      mimeType: 'text/plain',
      size: Buffer.byteLength(bytes),
      fileHash: createHash('sha256').update(bytes).digest('hex'),
      temporaryPath,
      uploadDir: directory,
      assertScope: async () => {},
    });
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
test('lost response and concurrent retries return one durable source and one managed file', async () => {
  const id = randomUUID();
  const first = await upload(id); // Caller can lose this response after the commit.
  const retries = await Promise.all(Array.from({ length: 5 }, () => upload(id)));
  expect(retries.every((result) => result.replayed && result.source.id === first.source.id)).toBe(true);
  expect(await db.getRepository(KnowledgeSourceEntity).count()).toBe(1);
  expect(await readdir(directory)).toHaveLength(1);
  await expect(upload(id, 'different bytes')).rejects.toThrow('different file');
  await db.getRepository(KnowledgeSourceEntity).update(first.source.id, { status: 'disabled' as never });
  await expect(upload(id)).rejects.toThrow('previous upload was removed');
});
test('failed publication rolls back source and retains a fingerprint-bound file for safe retry', async () => {
  const id = randomUUID();
  fail = true;
  const before = await db.getRepository(KnowledgeSourceEntity).count();
  await expect(upload(id, 'retry bytes')).rejects.toThrow('simulated persistence');
  expect(await db.getRepository(KnowledgeSourceEntity).count()).toBe(before);
  expect(await readdir(directory)).toHaveLength(2);
  fail = false;
  await expect(upload(id, 'changed bytes')).rejects.toThrow('different file');
  const result = await upload(id, 'retry bytes');
  expect(result.replayed).toBe(false);
  expect((await upload(id, 'retry bytes')).source.id).toBe(result.source.id);
});
test('attempt identity is separated by principal and lab', async () => {
  const id = randomUUID();
  const first = await upload(id);
  principal = 'another-local-owner';
  const second = await upload(id);
  const third = await upload(id, 'same bytes', randomUUID());
  expect(new Set([first.source.id, second.source.id, third.source.id]).size).toBe(3);
});

test('a second SQLite connection can finish a rolled-back pending publication without delayed unlink', async () => {
  const id = randomUUID();
  fail = true;
  await expect(upload(id, 'cross connection bytes')).rejects.toThrow('simulated persistence');
  fail = false;
  const other = new DataSource({ ...db.options, synchronize: false });
  await other.initialize();
  await other.query('PRAGMA foreign_keys=OFF');
  try {
    const second = new KnowledgeUploadAttemptService(
      other,
      { execute: async () => ({ id: principal, activeAccountId: null }) } as never,
      {
        execute: async (input: object) => other.getRepository(KnowledgeSourceEntity).save({ ...input, status: 'pending' } as never),
      } as never,
    );
    const bytes = 'cross connection bytes';
    const temporaryPath = join(directory, `${randomUUID()}.partial`);
    await writeFile(temporaryPath, bytes);
    try {
      const result = await second.publish({
        attemptId: id,
        principal: await second.capturePrincipal(),
        projectId: randomUUID() as never,
        labId: labId as never,
        originalName: 'notes.txt',
        safeName: 'notes.txt',
        mimeType: 'text/plain',
        size: Buffer.byteLength(bytes),
        fileHash: createHash('sha256').update(bytes).digest('hex'),
        temporaryPath,
        uploadDir: directory,
        assertScope: async () => {},
      });
      expect((await upload(id, bytes)).source.id).toBe(result.source.id);
      expect(await Bun.file(result.source.uri!).text()).toBe(bytes);
    } finally {
      await rm(temporaryPath, { force: true });
    }
  } finally {
    await other.destroy();
  }
});
