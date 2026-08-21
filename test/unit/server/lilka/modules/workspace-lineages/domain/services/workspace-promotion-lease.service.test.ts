import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { WorkspacePromotionLeaseService } from '@/server/lilka/workspace-lineages/domain/services/workspace-promotion-lease.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe.serial('WorkspacePromotionLeaseService', () => {
  const sources: DataSource[] = [];
  const directories: string[] = [];

  afterEach(async () => {
    for (const source of sources.splice(0)) if (source.isInitialized) await source.destroy();
    for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
  });

  async function createPair(): Promise<[WorkspacePromotionLeaseService, WorkspacePromotionLeaseService, DataSource]> {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-promotion-lease-'));
    directories.push(directory);
    const database = join(directory, 'lilka.sqlite');
    const first = await new DataSource({ type: 'sqlite', database }).initialize();
    const second = await new DataSource({ type: 'sqlite', database }).initialize();
    sources.push(first, second);
    const logger = createPinoLoggerMock() as never;
    return [new WorkspacePromotionLeaseService(first, logger), new WorkspacePromotionLeaseService(second, logger), first];
  }

  it('excludes a concurrent owner connected through another SQLite process', async () => {
    const [first, second] = await createPair();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = false;
    const owner = first.withLease('/repo\0main', async () => {
      entered = true;
      await blocked;
    });
    while (!entered) await Bun.sleep(1);

    await expect(second.withLease('/repo\0main', async () => undefined)).rejects.toThrow('already running in another process');
    release();
    await owner;
    await expect(second.withLease('/repo\0main', async () => 'acquired')).resolves.toBe('acquired');
  });

  it('reclaims an expired lease left by a crashed process', async () => {
    const [first, second, dataSource] = await createPair();
    await first.withLease('bootstrap', async () => undefined);
    await dataSource.query('INSERT INTO workspace_promotion_lease(lockKey, ownerToken, expiresAt, updatedAt) VALUES (?, ?, ?, ?)', [
      '/repo\0main',
      'dead-owner',
      Date.now() - 1,
      Date.now() - 10_000,
    ]);

    await expect(second.withLease('/repo\0main', async () => 'recovered')).resolves.toBe('recovered');
  });
});
