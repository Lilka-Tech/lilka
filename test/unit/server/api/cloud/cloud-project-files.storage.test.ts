import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Repository } from 'typeorm';
import type { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import type { FileBlobRef } from '@/server/apps/coding-agents/cloud/domain/cloud-project-file.port';
import type { CloudProjectFileEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-project-file.entity';
import type {
  CloudProjectFileRepository,
  InsertInitialFileInput,
  UpdateFileVersionInput,
} from '@/server/apps/coding-agents/cloud/domain/repositories/cloud-project-file.repository';
import { CloudProjectFileService, type ProjectStorageMeteringPort } from '@/server/apps/coding-agents/cloud/domain/services/cloud-project-file.service';
import { ProjectStorageMeteringService } from '@/server/apps/coding-agents/cloud/domain/services/project-storage-metering.service';
import { CloudProjectFileStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-project-file.store';
import { TypeOrmCloudProjectFileRepository } from '@/server/apps/coding-agents/cloud/outbound/typeorm-cloud-project-file.repository';

interface FakeRow extends CloudProjectFileEntity {}

function fakeFileRepository(rows: FakeRow[]) {
  const repo = {
    async find() {
      return [...rows];
    },
    async findOne({ where }: { where: Partial<FakeRow> }) {
      return rows.find((r) => r.projectId === where.projectId && r.path === where.path) ?? null;
    },
    create(input: Partial<FakeRow>) {
      return input as FakeRow;
    },
    async save(row: FakeRow) {
      rows.push(row);
      return row;
    },
    async update(criteria: Partial<FakeRow>, patch: Partial<FakeRow>) {
      const row = rows.find((r) => r.projectId === criteria.projectId && r.path === criteria.path && r.version === criteria.version);
      if (!row) return { affected: 0 };
      Object.assign(row, patch);
      return { affected: 1 };
    },
  } as unknown as Repository<CloudProjectFileEntity>;
  return new TypeOrmCloudProjectFileRepository(repo);
}

describe('TypeOrmCloudProjectFileRepository.updateIfVersionMatches', () => {
  it('increments the version and returns the updated row when the base version matches (CLOUD-07)', async () => {
    const rows: FakeRow[] = [{ projectId: 'p1', path: 'a.txt', version: 1, objectKey: 'old', checksum: 'sha256:old', size: 3 } as FakeRow];
    const repository = fakeFileRepository(rows);

    const updated = await repository.updateIfVersionMatches('p1', 'a.txt', 1, { objectKey: 'new', checksum: 'sha256:new', size: 5 });

    expect(updated?.version).toBe(2);
    expect(updated?.objectKey).toBe('new');
  });

  it('returns null and does not mutate when the base version does not match (CLOUD-08 conflict)', async () => {
    const rows: FakeRow[] = [{ projectId: 'p1', path: 'a.txt', version: 3, objectKey: 'cur', checksum: 'sha256:cur', size: 4 } as FakeRow];
    const repository = fakeFileRepository(rows);

    const updated = await repository.updateIfVersionMatches('p1', 'a.txt', 1, { objectKey: 'new', checksum: 'sha256:new', size: 5 });

    expect(updated).toBeNull();
    expect(rows[0].version).toBe(3);
    expect(rows[0].objectKey).toBe('cur');
  });

  it('inserts the initial file at version 1 and lists it by project (CLOUD-01 initial publish)', async () => {
    const rows: FakeRow[] = [];
    const repository = fakeFileRepository(rows);

    const inserted = await repository.insertInitial({ tenantId: 't1', projectId: 'p1', path: 'a.txt', objectKey: 'k', checksum: 'sha256:k', size: 2 });
    const listed = await repository.listByProject('p1');

    expect(inserted.version).toBe(1);
    expect(inserted.state).toBe('active');
    expect(listed).toHaveLength(1);
    expect(listed[0].path).toBe('a.txt');
  });
});

function buildFileService() {
  const rows: CloudProjectFileEntity[] = [];
  const meterCalls: number[] = [];

  const repository: CloudProjectFileRepository = {
    async listByProject(projectId) {
      return rows.filter((r) => r.projectId === projectId);
    },
    async findByPath(projectId, filePath) {
      return rows.find((r) => r.projectId === projectId && r.path === filePath) ?? null;
    },
    async insertInitial(input: InsertInitialFileInput) {
      const row = { ...input, id: `id-${rows.length}`, version: 1, state: 'active' } as CloudProjectFileEntity;
      rows.push(row);
      return row;
    },
    async updateIfVersionMatches(projectId, filePath, expectedVersion, update: UpdateFileVersionInput) {
      const row = rows.find((r) => r.projectId === projectId && r.path === filePath && r.version === expectedVersion);
      if (!row) return null;
      Object.assign(row, update, { version: expectedVersion + 1 });
      return row;
    },
  } as CloudProjectFileRepository;

  let counter = 0;
  const store = {
    async put(_tenant: string, _project: string, bytes: Uint8Array): Promise<FileBlobRef> {
      counter += 1;
      return { objectKey: `k${counter}`, checksum: `sha256:c${counter}`, size: bytes.byteLength };
    },
    async read() {
      return new Uint8Array();
    },
    async delete() {},
  };

  const metering: ProjectStorageMeteringPort = {
    async recordStorageDelta(_t, _p, byteHours) {
      meterCalls.push(byteHours);
    },
  };

  const service = new CloudProjectFileService(repository as CloudProjectFileRepository, store as never, metering);
  return { service, rows, meterCalls };
}

const bytes = (s: string) => new TextEncoder().encode(s);

describe('CloudProjectFileService', () => {
  it('publish stores each file at initial version 1 and meters usage (CLOUD-01/03)', async () => {
    const { service, meterCalls } = buildFileService();

    const result = await service.publish('t1', 'p1', [
      { path: 'a.txt', bytes: bytes('aa') },
      { path: 'b.txt', bytes: bytes('bbb') },
    ]);

    expect(result.files.map((f) => f.version)).toEqual([1, 1]);
    expect(meterCalls).toEqual([5]);
  });

  it('pull returns the current version of each file from the source of truth (CLOUD-06)', async () => {
    const { service } = buildFileService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);

    const manifest = await service.pull('t1', 'p1');

    expect(manifest).toHaveLength(1);
    expect(manifest[0]).toMatchObject({ path: 'a.txt', version: 1 });
  });

  it('push with an up-to-date base is accepted and increments the version (CLOUD-07)', async () => {
    const { service } = buildFileService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);

    const result = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('zzzz') }, 1);

    expect(result).toEqual({ status: 'ok', version: 2 });
  });

  it('push with a stale base is rejected as conflict and does not overwrite (CLOUD-08)', async () => {
    const { service, rows } = buildFileService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);
    await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('zzzz') }, 1);

    const result = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('stale') }, 1);

    expect(result).toEqual({ status: 'conflict', version: 2 });
    expect(rows[0].version).toBe(2);
  });

  it('concurrent push on the same base: only the first matching write wins (CLOUD-15)', async () => {
    const { service } = buildFileService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);

    const first = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('first') }, 1);
    const second = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('second') }, 1);

    expect(first).toEqual({ status: 'ok', version: 2 });
    expect(second).toEqual({ status: 'conflict', version: 2 });
  });
});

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
    const payload = new TextEncoder().encode('hello project file');

    const ref = await store.put('tenant-1', 'project-1', payload);
    const read = await store.read(ref, 'tenant-1');

    expect(ref.size).toBe(payload.byteLength);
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

describe('ProjectStorageMeteringService', () => {
  function buildMeteringService() {
    const recorded: Array<{ metric: string; quantity: number }> = [];
    const ledger = {
      record: mock(async (input: { metric: string; quantity: number }) => {
        recorded.push({ metric: input.metric, quantity: input.quantity });
        return 'created' as const;
      }),
    } as unknown as UsageLedgerService;
    return { service: new ProjectStorageMeteringService(ledger), recorded };
  }

  it('does not record when the sampled byte-hours is zero (never blocks, just skips)', async () => {
    const { service, recorded } = buildMeteringService();

    await service.recordStorageDelta('t1', 'p1', 0, new Date());

    expect(recorded).toHaveLength(0);
  });

  it('does not record when the sampled byte-hours is negative', async () => {
    const { service, recorded } = buildMeteringService();

    await service.recordStorageDelta('t1', 'p1', -5, new Date());

    expect(recorded).toHaveLength(0);
  });

  it('records a floored positive quantity with the storage_byte_hours metric (CLOUD-03)', async () => {
    const { service, recorded } = buildMeteringService();

    await service.recordStorageDelta('t1', 'p1', 10.9, new Date());

    expect(recorded).toEqual([{ metric: 'storage_byte_hours', quantity: 10 }]);
  });
});
