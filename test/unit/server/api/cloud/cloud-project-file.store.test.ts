import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CloudProjectFileStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-project-file.store';

// Spec anchor: CLOUD-16 (IF o sync é interrompido no meio THEN the system SHALL manter a fonte da
// verdade consistente e permitir retomar sem corromper arquivos parcialmente enviados) — atomic
// write + integrity validation. Design: read valida escopo + checksum + size.

describe('CloudProjectFileStore', () => {
  let root: string;
  let store: CloudProjectFileStore;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'cpf-store-'));
    store = new CloudProjectFileStore(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('round-trips the exact bytes on put then read (consistent source of truth)', async () => {
    const bytes = new TextEncoder().encode('hello project file');

    const ref = await store.put('tenant-1', 'project-1', bytes);
    const read = await store.read(ref, 'tenant-1');

    expect(ref.size).toBe(bytes.byteLength);
    expect(new TextDecoder().decode(read)).toBe('hello project file');
  });

  it('rejects read when the object key does not belong to the tenant (scope violation)', async () => {
    const ref = await store.put('tenant-1', 'project-1', new TextEncoder().encode('data'));

    await expect(store.read(ref, 'tenant-2')).rejects.toThrow('Project file does not belong to tenant');
  });

  it('rejects read when the checksum does not match the stored bytes (integrity)', async () => {
    const ref = await store.put('tenant-1', 'project-1', new TextEncoder().encode('data'));

    await expect(store.read({ ...ref, checksum: 'sha256:deadbeef' }, 'tenant-1')).rejects.toThrow('Project file checksum mismatch');
  });

  it('rejects read when the declared size does not match the stored bytes (integrity)', async () => {
    const ref = await store.put('tenant-1', 'project-1', new TextEncoder().encode('data'));

    await expect(store.read({ ...ref, size: ref.size + 1 }, 'tenant-1')).rejects.toThrow('Project file size mismatch');
  });
});
