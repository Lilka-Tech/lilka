import { afterAll, beforeAll, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { AgentKnowledgeLabBindingEntity } from '@/server/lilka/knowledge-labs/domain/entities/agent-knowledge-lab-binding.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

let db: DataSource;
let create: CreateAgentUseCase;
let update: UpdateAgentUseCase;
let repository: AgentRepositoryAdapter;
let projectA: ProjectEntity;
let projectB: ProjectEntity;
let labs: KnowledgeLabEntity[];
beforeAll(async () => {
  db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true });
  await db.initialize();
  const logger = createPinoLoggerMock() as never;
  repository = new AgentRepositoryAdapter(
    db.getRepository(AgentEntity),
    db.getRepository(ToolCallPermissionEntity),
    db.getRepository(ModelEntity),
    db.getRepository(AcpProviderEntity),
    db.getRepository(DecisionModelEntity),
    logger,
  );
  const bindings = new AgentKnowledgeLabBindingService(db.getRepository(AgentKnowledgeLabBindingEntity), db.getRepository(KnowledgeLabEntity));
  const capabilities = { assertSelectable: async () => undefined } as never;
  create = new CreateAgentUseCase(logger, repository, capabilities, undefined, bindings);
  update = new UpdateAgentUseCase(logger, repository, capabilities, bindings);
  projectA = await db.getRepository(ProjectEntity).save({ name: 'Bindings A' });
  projectB = await db.getRepository(ProjectEntity).save({ name: 'Bindings B' });
  labs = [];
  for (const [index, projectId] of [projectA.id, projectA.id, projectB.id].entries())
    labs.push(await db.getRepository(KnowledgeLabEntity).save({ projectId, name: `Lab ${index}`, status: 'active' }));
}, 30_000);
afterAll(async () => {
  if (db?.isInitialized) await db.destroy();
});
async function assertBindings(agentId: AgentEntity['id'], expected: string[]) {
  const read = await repository.findAgentById(agentId);
  expect([...(read.knowledgeLabIds ?? [])].sort()).toEqual([...expected].sort());
  expect((await db.getRepository(AgentKnowledgeLabBindingEntity).findBy({ agentId })).map((row) => row.labId).sort()).toEqual([...expected].sort());
  const mirror = await db.query('SELECT knowledgeLabIds FROM agent_entity WHERE id=?', [agentId]);
  expect(JSON.parse(mirror[0].knowledgeLabIds).sort()).toEqual([...expected].sort());
}
test('create/update deduplicate, replace/remove, reject invalid bindings and clear ownership transitions atomically', async () => {
  const agent = await create.execute({
    name: 'Bound A',
    description: 'Binding fixture',
    systemPrompt: '',
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: projectA.id,
    knowledgeLabIds: [labs[0].id, labs[0].id, labs[1].id],
  });
  await assertBindings(agent.id, [labs[0].id, labs[1].id]);
  const count = await db.getRepository(AgentEntity).count();
  await expect(
    create.execute({
      name: 'Invalid global',
      description: 'Invalid binding fixture',
      systemPrompt: '',
      scopeType: AgentScopeType.GLOBAL,
      knowledgeLabIds: [labs[0].id],
    }),
  ).rejects.toThrow();
  expect(await db.getRepository(AgentEntity).count()).toBe(count);
  for (const invalid of [[labs[2].id], [crypto.randomUUID()]]) {
    await expect(update.execute(agent.id, { name: 'Must not persist', knowledgeLabIds: invalid as never })).rejects.toThrow();
    expect((await repository.findAgentById(agent.id)).name).toBe('Bound A');
    await assertBindings(agent.id, [labs[0].id, labs[1].id]);
  }
  await db.getRepository(KnowledgeLabEntity).update(labs[1].id, { status: 'archived' });
  await expect(update.execute(agent.id, { knowledgeLabIds: [labs[1].id] })).rejects.toThrow();
  await db.getRepository(KnowledgeLabEntity).update(labs[1].id, { status: 'active' });
  await update.execute(agent.id, { knowledgeLabIds: [labs[1].id] });
  await assertBindings(agent.id, [labs[1].id]);
  await update.execute(agent.id, { knowledgeLabIds: [] });
  await assertBindings(agent.id, []);
  await update.execute(agent.id, { knowledgeLabIds: [labs[0].id] });
  await update.execute(agent.id, { scopeProjectId: projectB.id });
  await assertBindings(agent.id, []);
  expect((await repository.findAgentById(agent.id)).scopeProjectId).toBe(projectB.id);
  await update.execute(agent.id, { scopeProjectId: projectA.id, knowledgeLabIds: [labs[0].id] });
  await assertBindings(agent.id, [labs[0].id]);
  await db.query("CREATE TRIGGER reject_binding BEFORE INSERT ON agent_knowledge_lab_binding_entity BEGIN SELECT RAISE(ABORT, 'binding unavailable'); END");
  await expect(update.execute(agent.id, { knowledgeLabIds: [labs[1].id] })).rejects.toThrow('binding unavailable');
  await assertBindings(agent.id, [labs[0].id]);
  await db.query('DROP TRIGGER reject_binding');
  await update.execute(agent.id, { scopeType: AgentScopeType.GLOBAL });
  await assertBindings(agent.id, []);
  expect((await repository.findAgentById(agent.id)).scopeProjectId).toBeNull();
});
