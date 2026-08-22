import { describe, expect, it } from 'bun:test';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';

const logger = { info: () => undefined, debug: () => undefined } as any;
const projectId = '00000000-0000-4000-8000-000000000001';
const agentId = '00000000-0000-4000-8000-000000000002';
const permittedMcpId = '00000000-0000-4000-8000-000000000003';
const projectMcpId = '00000000-0000-4000-8000-000000000004';
const permittedSkillId = '00000000-0000-4000-8000-000000000005';
const projectSkillId = '00000000-0000-4000-8000-000000000006';

function createUseCase() {
  const agent = {
    id: agentId,
    name: 'Projeto agent',
    description: 'Escopo do projeto',
    type: AgentType.INTERNAL,
    toolUseMode: AgentCapabilityMode.DIRECT,
    skillUseMode: AgentCapabilityMode.DIRECT,
    mcpUseMode: AgentCapabilityMode.DIRECT,
    toolCallPermissions: [{ mcpId: permittedMcpId }, { skillId: permittedSkillId }, { toolId: '00000000-0000-4000-8000-000000000099' }],
  };
  const mcp = (id: string, originProjectId: string | null = null) => ({ id, name: `MCP ${id}`, originProjectId, tools: [] });
  const skill = (id: string, originProjectId: string | null = null) => ({ id, name: `Skill ${id}`, description: 'safe', originProjectId, files: [] });
  return new BuildProjectSnapshotUseCase(
    logger,
    {
      findById: async () => ({
        id: projectId,
        name: 'Project',
        emoji: null,
        description: null,
        visibility: ProjectVisibility.SHARED,
        linkedAgentIds: [agentId],
        linkedAgencyIds: [],
      }),
    },
    { findAgentsByIds: async () => [agent] },
    { findAgenciesByIds: async () => [] },
    { queryMemories: async () => [], findScopeSetting: async () => null },
    { findAllByProjectId: async () => [] },
    { findAllCommands: async () => [] },
    {
      findByIds: async (ids: string[]) => (ids.includes(permittedMcpId) ? [mcp(permittedMcpId)] : []),
      findByOriginProjectId: async () => [mcp(projectMcpId, projectId)],
      findAll: async () => {
        throw new Error('global MCP lookup must not be called');
      },
    },
    {
      findByIds: async (ids: string[]) => (ids.includes(permittedSkillId) ? [skill(permittedSkillId)] : []),
      findByOriginProjectId: async () => [skill(projectSkillId, projectId)],
      findAll: async () => {
        throw new Error('global skill lookup must not be called');
      },
    },
    { getOrCreateHarnessRef: async (_projectId: string, type: string, id: string) => `${type}:${id}` },
    { find: async () => [] },
    { createQueryBuilder: () => ({ where: () => ({ getMany: async () => [] }) }) },
    { createQueryBuilder: () => ({ where: () => ({ getMany: async () => [] }) }) },
    { find: async () => [] },
    { find: async () => [] },
    { find: async () => [] },
    { find: async () => [] },
    { find: async () => [] },
  ) as any;
}

describe('BuildProjectSnapshotUseCase capability closure', () => {
  it('exports only agent-permitted or project-origin MCPs and skills, never global resources', async () => {
    const snapshot = await createUseCase().execute(projectId);

    expect(snapshot.harness.mcps.map((item) => item.ref).sort()).toEqual([`mcp:${permittedMcpId}`, `mcp:${projectMcpId}`].sort());
    expect(snapshot.harness.skills.map((item) => item.ref).sort()).toEqual([`skill:${permittedSkillId}`, `skill:${projectSkillId}`].sort());
    expect(snapshot.harness.agents[0]?.mcpRefs).toEqual([`mcp:${permittedMcpId}`]);
    expect(snapshot.harness.agents[0]?.skillRefs).toEqual([`skill:${permittedSkillId}`]);
    expect(snapshot.harness.agents[0]?.toolPermissionRefs).toEqual([]);
  });
});
