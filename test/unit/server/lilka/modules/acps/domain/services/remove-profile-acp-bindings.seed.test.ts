import { expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { RemoveProfileAcpBindingsSeed } from '@/server/lilka/acps/outbound/seed/remove-profile-acp-bindings.seed';

it('removes obsolete profile routing idempotently without deleting configured ACP connections', async () => {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE acp_registry_binding (providerId TEXT); CREATE TABLE acp_registry_requirement (id TEXT); CREATE TABLE acp_registry_binding_migration (id TEXT); CREATE TABLE acp_provider (id TEXT); INSERT INTO acp_provider VALUES ("selected-connection")');
    const seed = new RemoveProfileAcpBindingsSeed({ query: async (sql: string) => db.exec(sql) } as never);
    await seed.onModuleInit();
    await seed.onModuleInit();
    expect(db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()).toEqual([{ name: 'acp_provider' }]);
    expect(db.query('SELECT id FROM acp_provider').get()).toEqual({ id: 'selected-connection' });
  } finally {
    db.close();
  }
});
