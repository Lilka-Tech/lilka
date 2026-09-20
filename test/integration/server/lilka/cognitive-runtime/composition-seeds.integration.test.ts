import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentCompositionSeedService } from '@/server/lilka/agents/outbound/seed/agent-composition-seed.service';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createTestApp, modules } from '../setup';

describe('COMP-08 editable project composition seeds', () => {
  let app: Awaited<ReturnType<typeof createTestApp>>['app'];
  let projectId: UUID;
  beforeAll(async () => {
    ({ app } = await createTestApp([modules.agents, modules.providers, modules.models, modules.tools]));
    const project = await app.get(DataSource).getRepository(ProjectEntity).save({ name: 'Controlled composition seed test' });
    projectId = project.id as UUID;
  });
  afterAll(async () => {
    await app?.close();
  });

  test('installs real links, preserves edited policy and never selects an unrequested generative provider', async () => {
    const decision = await app.get(DataSource).getRepository(DecisionModelEntity).findOneByOrFail({ backendKind: DecisionBackendKind.JEV });
    const installer = app.get(AgentCompositionSeedService);
    const installed = await installer.install({ projectId, decisionEngine: { kind: 'decision', id: decision.id } });
    expect(Object.keys(installed.agents).sort()).toEqual(['system1First', 'system1Only', 'system2First', 'system2Only']);
    const loaded = await app.get(AgentRepository).findAgentById(installed.agents.system1First.id);
    expect(loaded.toolCallPermissions).toHaveLength(1);
    expect(loaded.toolCallPermissions[0]).toMatchObject({
      kind: 'advisor',
      advisorAgentId: installed.agents.system2Only.id,
      advisorPolicy: { control: 'consult', context: { includeMemory: false, includeKnowledge: false } },
    });
    const reverse = await app.get(AgentRepository).findAgentById(installed.agents.system2First.id);
    expect(reverse.toolCallPermissions[0].advisorAgentId).toBe(installed.agents.system1Only.id);
    expect(installed.agents.system1Only.toolCallPermissions ?? []).toEqual([]);
    expect(installed.agents.system2Only.cognitivePolicy?.routes.loop?.engines).toEqual([]);
    expect(installed.missingConfiguration.some((reason) => reason.includes('generative engine'))).toBe(true);
    expect(Object.keys(installed.agents.system1First.cognitivePolicy!.routes)).toEqual(['loop', 'tool_selection', 'tool_arguments', 'subagent_selection']);
    expect(installed.agents.system1First.cognitivePolicy?.routes.generation).toBeUndefined();
    await app
      .get(UpdateAgentUseCase)
      .execute(installed.agents.system1Only.id, { name: 'My edited decision agent', systemPrompt: 'Keep this user instruction' });
    const again = await installer.install({ projectId });
    expect(again.agents.system1Only.id).toBe(installed.agents.system1Only.id);
    expect(again.agents.system1Only.name).toBe('My edited decision agent');
    expect(again.agents.system1Only.systemPrompt).toBe('Keep this user instruction');
    expect(again.agents.system1Only.cognitivePolicy?.routes.loop?.engines).toEqual([{ kind: 'decision', id: decision.id }]);
    expect(await app.get(DataSource).query('SELECT COUNT(*) AS total FROM lilka_agent_seed_installation WHERE projectId = ?', [projectId])).toEqual([
      { total: 4 },
    ]);
  });
});
