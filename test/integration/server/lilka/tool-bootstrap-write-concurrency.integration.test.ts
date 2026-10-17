import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';
import { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('coordinates fresh tool catalog saves with an overlapping model-style startup transaction', async () => {
  const database = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ToolEntity, ToolGroupEntity], synchronize: true }).initialize();
  try {
    const logger = { debug() {}, info() {} } as any;
    const tools = new ToolRepository(logger, database.getRepository(ToolEntity), database.getRepository(ToolGroupEntity));
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const sync = runSerializedTransaction(database, async (manager) => {
      await manager.query('CREATE TABLE startup_models (name text)');
      entered();
      await gate;
      await manager.query('INSERT INTO startup_models(name) VALUES (?)', ['model']);
    });
    await started;
    let savesFinished = false;
    const catalog = Promise.all(
      Array.from({ length: 20 }, (_, i) => tools.createTool({ name: `tool-${i}`, description: 'fixture', source: 'internal', parametersSchema: {} })),
    ).then(() => {
      savesFinished = true;
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(savesFinished).toBe(false);
    release();
    await Promise.all([sync, catalog]);
    expect(await database.getRepository(ToolEntity).count()).toBe(20);
    expect(await database.query('SELECT name FROM startup_models')).toEqual([{ name: 'model' }]);
    expect(database.createQueryRunner().isTransactionActive).toBe(false);
  } finally {
    await database.destroy();
  }
});
