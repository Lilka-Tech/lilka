import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class ConversationProcessingMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(agency_entity)');
      if (columns.length && !columns.some((column) => column.name === 'conversationProcessing'))
        await manager.query('ALTER TABLE agency_entity ADD COLUMN conversationProcessing text');
      await manager.query(`CREATE TABLE IF NOT EXISTS conversation_processing_run (
        id varchar PRIMARY KEY NOT NULL, agencyId varchar NOT NULL, conversationId varchar NOT NULL,
        projectId varchar NOT NULL, sourceHash varchar NOT NULL, policyHash varchar NOT NULL,
        payload text NOT NULL, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(agencyId,conversationId,sourceHash,policyHash))`);
    });
  }
}
