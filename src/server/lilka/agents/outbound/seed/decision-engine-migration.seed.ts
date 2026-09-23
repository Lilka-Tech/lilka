import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { DecisionEngineEntity, DEFAULT_DECISION_ENGINE_ID } from '../../domain/entities/decision-engine.entity';

@Injectable()
export class DecisionEngineMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS decision_engine_entity (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL, description text NOT NULL DEFAULT \'\', projectId varchar, isDefault boolean NOT NULL DEFAULT 0, revision integer NOT NULL DEFAULT 1, graph text NOT NULL)');
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (columns.length && !columns.some((column) => column.name === 'decisionEngineId')) await manager.query('ALTER TABLE agent_entity ADD COLUMN decisionEngineId varchar');
      const engines = manager.getRepository(DecisionEngineEntity);
      if (!(await engines.findOneBy({ id: DEFAULT_DECISION_ENGINE_ID }))) await engines.save({
        id: DEFAULT_DECISION_ENGINE_ID,
        name: 'Engine padrão System 1',
        description: 'Decide a próxima ação, executa Tools autorizadas e repete até concluir.',
        projectId: null,
        isDefault: true,
        revision: 1,
        graph: createSystemOneGraphPreset(),
      });
    });
  }
}
