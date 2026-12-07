import { describe, expect, it } from 'bun:test';
import type { FileBlobRef } from '@/server/apps/coding-agents/cloud/domain/cloud-project-file.port';
import type { CloudProjectFileEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-project-file.entity';
import type {
  CloudProjectFileRepository,
  InsertInitialFileInput,
  UpdateFileVersionInput,
} from '@/server/apps/coding-agents/cloud/domain/repositories/cloud-project-file.repository';
import { CloudProjectFileService, type ProjectStorageMeteringPort } from '@/server/apps/coding-agents/cloud/domain/services/cloud-project-file.service';

// Spec anchors: CLOUD-06 (pull entrega versão atual), CLOUD-07 (push base atual aceito e versiona),
// CLOUD-08 (push base desatualizada → conflict), CLOUD-15 (push concorrente: só o 1º que casa é aceito).

function buildService() {
  const rows: CloudProjectFileEntity[] = [];
  const meterCalls: number[] = [];

  const repository: CloudProjectFileRepository = {
    async listByProject(projectId) {
      return rows.filter((r) => r.projectId === projectId);
    },
    async findByPath(projectId, path) {
      return rows.find((r) => r.projectId === projectId && r.path === path) ?? null;
    },
    async insertInitial(input: InsertInitialFileInput) {
      const row = { ...input, id: `id-${rows.length}`, version: 1, state: 'active' } as CloudProjectFileEntity;
      rows.push(row);
      return row;
    },
    async updateIfVersionMatches(projectId, path, expectedVersion, update: UpdateFileVersionInput) {
      const row = rows.find((r) => r.projectId === projectId && r.path === path && r.version === expectedVersion);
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
    const { service, meterCalls } = buildService();

    const result = await service.publish('t1', 'p1', [
      { path: 'a.txt', bytes: bytes('aa') },
      { path: 'b.txt', bytes: bytes('bbb') },
    ]);

    expect(result.files.map((f) => f.version)).toEqual([1, 1]);
    expect(meterCalls).toEqual([5]);
  });

  it('pull returns the current version of each file from the source of truth (CLOUD-06)', async () => {
    const { service } = buildService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);

    const manifest = await service.pull('t1', 'p1');

    expect(manifest).toHaveLength(1);
    expect(manifest[0]).toMatchObject({ path: 'a.txt', version: 1 });
  });

  it('push with an up-to-date base is accepted and increments the version (CLOUD-07)', async () => {
    const { service } = buildService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);

    const result = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('zzzz') }, 1);

    expect(result).toEqual({ status: 'ok', version: 2 });
  });

  it('push with a stale base is rejected as conflict and does not overwrite (CLOUD-08)', async () => {
    const { service, rows } = buildService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);
    await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('zzzz') }, 1); // moves to version 2

    const result = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('stale') }, 1);

    expect(result).toEqual({ status: 'conflict', version: 2 });
    expect(rows[0].version).toBe(2);
  });

  it('concurrent push on the same base: only the first matching write wins (CLOUD-15)', async () => {
    const { service } = buildService();
    await service.publish('t1', 'p1', [{ path: 'a.txt', bytes: bytes('aa') }]);

    const first = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('first') }, 1);
    const second = await service.push('t1', 'p1', { path: 'a.txt', bytes: bytes('second') }, 1);

    expect(first).toEqual({ status: 'ok', version: 2 });
    expect(second).toEqual({ status: 'conflict', version: 2 });
  });
});
