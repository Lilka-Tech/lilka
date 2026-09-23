import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema, type Repository } from 'typeorm';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { HookActionEntity, HookDefinitionEntity } from '@/server/lilka/hooks/domain';
import { TypeOrmProjectSnapshotUnitOfWorkAdapter } from '@/server/lilka/projects/outbound/adapters/typeorm-project-snapshot-unit-of-work.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

type AgentRow = { id: string; name: string; type: string };
const AgentSchema = new EntitySchema<AgentRow>({
  name: 'HookDeletionAgent',
  columns: { id: { type: String, primary: true }, name: { type: String }, type: { type: String } },
});

class AgentRepositoryFixture {
  constructor(private readonly repository: Repository<AgentRow>) {}
  findAgentById(id: string) {
    return this.repository.findOneByOrFail({ id });
  }
  async deleteAgent(id: string) {
    const row = await this.repository.findOneByOrFail({ id });
    await this.repository.delete(id);
    return row;
  }
}

describe('Agent owned Hook lifecycle', () => {
  it('deletes Agent Hook configuration and Actions while retaining execution trace history', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [AgentSchema, HookDefinitionEntity, HookActionEntity, ExecutionTraceEntity],
    }).initialize();
    try {
      const agentId = randomUUID();
      const projectId = randomUUID();
      await db.getRepository(AgentSchema).save({ id: agentId, name: 'Deletable Agent', type: AgentType.INTERNAL });
      const definition = await db.getRepository(HookDefinitionEntity).save({
        ownerType: 'agent',
        ownerId: agentId,
        boundary: 'run',
        phase: 'before',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        migrationSource: null,
      });
      await db.getRepository(HookActionEntity).save({
        hookDefinitionId: definition.id,
        kind: 'command',
        enabled: true,
        order: 0,
        condition: null,
        config: { kind: 'command', argv: ['/bin/echo', 'done'] } as never,
        failurePolicy: { kind: 'continue' },
        revision: 1,
      });
      const trace = await db.getRepository(ExecutionTraceEntity).save({ projectId, status: 'completed', kind: 'conversation' });
      const logger = { info: () => undefined, setContext: () => undefined, debug: () => undefined } as never;
      const noReferences = { find: async () => [] } as never;
      const useCase = new DeleteAgentUseCase(
        logger,
        new AgentRepositoryFixture(db.getRepository(AgentSchema)) as never,
        noReferences,
        noReferences,
        undefined,
        new TypeOrmProjectSnapshotUnitOfWorkAdapter(db),
        db.getRepository(HookDefinitionEntity),
      );

      await useCase.execute(agentId as never);
      expect(await db.getRepository(HookDefinitionEntity).countBy({ ownerType: 'agent', ownerId: agentId })).toBe(0);
      expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: definition.id })).toBe(0);
      expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).toMatchObject({ id: trace.id, status: 'completed' });
    } finally {
      await db.destroy();
    }
  });
});
