import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AcpProviderRepositoryAdapter } from '@/server/lilka/acps/outbound/adapters/acp-provider.repository.adapter';

it('commits an ACP candidate atomically and refuses a stale configuration snapshot', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [AcpProviderEntity], synchronize: true }).initialize();
  try {
    const repo = db.getRepository(AcpProviderEntity);
    const adapter = new AcpProviderRepositoryAdapter(repo, { info() {} } as any);
    const original = await adapter.create({ name: 'QA', command: 'qa-acp', envData: { KEY: 'initial' } });
    const replacement = await adapter.updateIfUnchanged(original.id, original, { envData: { KEY: 'replacement' } });
    expect(replacement.envData).toEqual({ KEY: 'replacement' });
    await expect(adapter.updateIfUnchanged(original.id, original, { envData: { KEY: 'stale' } })).rejects.toThrow('changed');
    expect((await adapter.findById(original.id)).envData).toEqual({ KEY: 'replacement' });
    const table = repo.metadata.tableName;
    await db.query(`CREATE TRIGGER reject_candidate BEFORE UPDATE ON "${table}" BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    await expect(adapter.updateIfUnchanged(original.id, replacement, { envData: { KEY: 'failed' } })).rejects.toThrow('fixture failure');
    expect((await adapter.findById(original.id)).envData).toEqual({ KEY: 'replacement' });
  } finally {
    await db.destroy();
  }
});
