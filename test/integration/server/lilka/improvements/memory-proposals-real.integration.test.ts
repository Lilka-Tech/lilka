import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryProposalTargetService } from '@/server/lilka/improvements/domain/services/memory-proposal-target.service';
import { nativeMemoryFixture } from '../../../../shared/native-memory-fixture';

it('COMP-13/14 applies a reviewed page in a real isolated native SQLite project store, verifies readback and blocks stale overwrite', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-proposal-'));
  const { db, gateway } = await nativeMemoryFixture(join(root, 'fixture.sqlite'));
  const projectId = randomUUID();
  const service = new MemoryProposalTargetService(
    { execute: async () => [{ project: { id: projectId, name: 'Controlled', localFolderPath: root } }, null] } as any,
    gateway,
  );
  try {
    const path = 'events/controlled.md';
    const original = await service.snapshot(projectId, path);
    expect(original.body).toBe(null);
    const body = '# Controlled memory\nA reviewed fact from a synthetic conversation.';
    const applied = await service.apply(projectId, { path, body, expectedVersion: original.version });
    expect(applied.path).toBe(path);
    expect((await service.snapshot(projectId, path)).body).toBe(body);
    expect(await service.apply(projectId, { path, body, expectedVersion: original.version })).toEqual({ path, unchanged: true });
    await expect(service.apply(projectId, { path, body: 'Unreviewed replacement', expectedVersion: original.version })).rejects.toThrow('changed since review');
    expect((await service.snapshot(projectId, path)).body).toBe(body);
    console.log(
      JSON.stringify({
        evidence: 'real-memory-proposal',
        runtimeVersion: 'native-1',
        scope: 'isolated-project',
        readback: true,
        staleOverwriteBlocked: true,
      }),
    );
  } finally {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
