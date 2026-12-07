import { describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import type { CloudProjectFileEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-project-file.entity';
import { TypeOrmCloudProjectFileRepository } from '@/server/apps/coding-agents/cloud/outbound/typeorm-cloud-project-file.repository';

// Spec anchor: CLOUD-07 (WHEN um membro envia push cuja base está atualizada THEN the system SHALL
// aceitar a escrita e incrementar a versão) and CLOUD-08 (base desatualizada → rejeitar). The
// version-conditional update mirrors updateSnapshotIfVersionMatches (per-file, @Unique(projectId,path)).

interface FakeRow extends CloudProjectFileEntity {}

function fakeRepo(rows: FakeRow[]) {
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
    const repository = fakeRepo(rows);

    const updated = await repository.updateIfVersionMatches('p1', 'a.txt', 1, { objectKey: 'new', checksum: 'sha256:new', size: 5 });

    expect(updated?.version).toBe(2);
    expect(updated?.objectKey).toBe('new');
  });

  it('returns null and does not mutate when the base version does not match (CLOUD-08 conflict)', async () => {
    const rows: FakeRow[] = [{ projectId: 'p1', path: 'a.txt', version: 3, objectKey: 'cur', checksum: 'sha256:cur', size: 4 } as FakeRow];
    const repository = fakeRepo(rows);

    const updated = await repository.updateIfVersionMatches('p1', 'a.txt', 1, { objectKey: 'new', checksum: 'sha256:new', size: 5 });

    expect(updated).toBeNull();
    expect(rows[0].version).toBe(3);
    expect(rows[0].objectKey).toBe('cur');
  });

  it('inserts the initial file at version 1 and lists it by project (CLOUD-01 initial publish)', async () => {
    const rows: FakeRow[] = [];
    const repository = fakeRepo(rows);

    const inserted = await repository.insertInitial({ tenantId: 't1', projectId: 'p1', path: 'a.txt', objectKey: 'k', checksum: 'sha256:k', size: 2 });
    const listed = await repository.listByProject('p1');

    expect(inserted.version).toBe(1);
    expect(inserted.state).toBe('active');
    expect(listed).toHaveLength(1);
    expect(listed[0].path).toBe('a.txt');
  });
});
