import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const projectId = '00000000-0000-4000-8000-000000000001';

describe('ApplyProjectSnapshotUseCase permissions', () => {
  it('rebuilds only portable MCP and skill permissions for imported agents', async () => {
    const agentUpdates: Array<{ id: string; data: unknown }> = [];
    let createdAgent = 0;
    let createdMcp = 0;
    let createdSkill = 0;
    const project = { id: projectId, remoteVersion: 1 };
    const entityRepo = { create: (value: any) => value, save: async (value: any) => value };
    const useCase = new ApplyProjectSnapshotUseCase(
      { info: () => undefined } as any,
      { findById: async () => project, update: async () => undefined },
      {
        createAgent: async () => ({ id: `agent-${++createdAgent}` }),
        updateAgent: async (id: string, data: unknown) => {
          agentUpdates.push({ id, data });
          return { id };
        },
      },
      { create: async () => ({ id: 'agency-1' }) },
      { create: async () => ({ id: 'step-1' }), update: async () => undefined },
      { upsertScopeSetting: async () => undefined },
      { execute: async () => ({ id: 'memory-1' }) },
      { createConversation: async () => ({ id: 'conversation-1' }) },
      { createCommand: async (value: any) => ({ ...value, id: 'command-1' }) },
      { create: async () => ({ id: `mcp-${++createdMcp}` }), update: async () => undefined },
      { registerMapping: async () => undefined },
      entityRepo,
      { create: (value: any) => ({ ...value, id: `skill-${++createdSkill}` }), save: async (value: any) => value },
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
    ) as any;
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'Imported', visibility: ProjectVisibility.SHARED },
      harness: {
        agents: [
          {
            ref: 'agent:source',
            name: 'Imported agent',
            description: 'desc',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DIRECT,
            skillUseMode: AgentCapabilityMode.DIRECT,
            mcpUseMode: AgentCapabilityMode.DIRECT,
            mcpRefs: ['mcp:source'],
            skillRefs: ['skill:source'],
            toolPermissionRefs: ['tool:must-not-import'],
          },
        ],
        agencies: [],
        mcps: [{ ref: 'mcp:source', name: 'Portable MCP', tools: [] }],
        skills: [{ ref: 'skill:source', name: 'Portable skill', description: 'desc', files: [] }],
      },
    };

    await useCase.execute(projectId, snapshot);

    expect(agentUpdates).toHaveLength(1);
    expect(agentUpdates[0]?.data).toEqual({
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
        { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
      ],
    });
  });
});
