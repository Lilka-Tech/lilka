import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MemoryCurationSchemaMigrationSeed } from './memory-curation-schema-migration.seed';

@Injectable()
export class HistoryWriteSchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly prior: MemoryCurationSchemaMigrationSeed,
  ) {}
  async onApplicationBootstrap(): Promise<void> {
    await this.prior.onApplicationBootstrap();
    await runSerializedTransaction(this.db, async (manager) => {
      const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(memory_curation_write_entity)');
      if (!columns.some((column) => column.name === 'operationKey'))
        await manager.query('ALTER TABLE memory_curation_write_entity ADD COLUMN operationKey varchar');
      for (const [name, type] of [
        ['batchId', 'varchar'],
        ['scopeId', 'varchar'],
        ['sourceIds', 'text'],
        ['request', 'text'],
        ['supersededByBatchId', 'varchar'],
      ]) {
        if (!columns.some((column) => column.name === name)) await manager.query(`ALTER TABLE memory_curation_write_entity ADD COLUMN ${name} ${type}`);
      }
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_memory_curation_write_operation_key ON memory_curation_write_entity(operationKey)');
      await manager.query(
        'CREATE INDEX IF NOT EXISTS IDX_memory_curation_write_reuse ON memory_curation_write_entity(backend, scopeType, scopeId, requestHash, status, supersededByBatchId, createdAt, id)',
      );
    });
  }
}
