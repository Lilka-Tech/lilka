import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { archivePhysicalBackendLog, MAX_BACKEND_LOG_TAIL_BYTES } from './storage-backend-log-archive.mjs';

async function setup() {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'log-archive-')),
    data = path.join(root, 'data'),
    artifacts = path.join(root, 'artifacts');
  await mkdir(path.join(data, 'logs'), { recursive: true });
  await mkdir(artifacts);
  return { environment: { runId: 'fixture', paths: { data, artifacts } }, exitConfirmedProof: { runId: 'fixture', remainingOwned: 0 } };
}
test('archives at most 2MiB of the actual private log and records truncation/digest', async () => {
  const input = await setup(),
    body = Buffer.alloc(MAX_BACKEND_LOG_TAIL_BYTES + 4096, 120);
  await writeFile(path.join(input.environment.paths.data, 'logs/lilka-server.log'), body);
  const result = await archivePhysicalBackendLog(input);
  expect(result.status).toBe('available');
  expect(result.offset).toBe(4096);
  expect(result.archivedBytes).toBe(MAX_BACKEND_LOG_TAIL_BYTES);
  expect(result.truncated).toBe(true);
  expect(await readFile(path.join(input.environment.paths.artifacts, result.file))).toEqual(body.subarray(4096));
  expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
});
test('missing log is explicitly unavailable; exit proof and symlinks are rejected', async () => {
  const input = await setup();
  expect((await archivePhysicalBackendLog(input)).status).toBe('unavailable');
  await expect(archivePhysicalBackendLog({ ...(await setup()), exitConfirmedProof: { runId: 'foreign', remainingOwned: 0 } })).rejects.toThrow('EXIT_REQUIRED');
  const linked = await setup();
  await symlink('/etc/hosts', path.join(linked.environment.paths.data, 'logs/lilka-server.log'));
  await expect(archivePhysicalBackendLog(linked)).rejects.toThrow('NOT_REGULAR');
});
