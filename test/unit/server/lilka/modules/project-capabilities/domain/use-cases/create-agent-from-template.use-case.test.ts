import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { CreateAgentFromTemplateUseCase } from '@/server/lilka/project-capabilities/domain/use-cases/create-agent-from-template.use-case';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { AgentCapabilityBindingSourceKind } from '@/server/shared/enums/capabilities/agent-capability-binding-source-kind.enum';
import { CapabilityKind } from '@/server/shared/enums/capabilities/capability-kind.enum';

describe('CreateAgentFromTemplateUseCase', () => {
  it('creates a project-scoped agent with default capability bindings from template', async () => {
    let bindings: Array<Record<string, unknown>> | null = null;
    const useCase = new CreateAgentFromTemplateUseCase(
      { info: () => {} } as any,
      {
        findCachedByProjectAndCapability: async () => ({
          kind: CapabilityKind.AGENT_TEMPLATE,
          manifest: {
            name: 'Research Agent',
            description: 'Finds and summarizes sources',
            type: AgentType.INTERNAL,
            capabilityIds: ['cap-skill-1', 'cap-mcp-1'],
          },
        }),
      } as any,
      {
        execute: async (data: Record<string, unknown>) => ({ id: 'agent-1', ...data }),
      } as any,
      {
        findAgentById: async () => ({
          id: 'agent-1',
          name: 'Research Agent',
          description: 'Finds and summarizes sources',
          scopeType: AgentScopeType.PROJECT,
          scopeProjectId: 'project-1',
        }),
      } as any,
      {
        execute: async (_agentId: string, nextBindings: Array<Record<string, unknown>>) => {
          bindings = nextBindings;
          return nextBindings;
        },
      } as any,
    );

    const agent = await useCase.execute({
      projectId: 'project-1' as never,
      capabilityId: 'template-1',
    });

    expect(agent.id).toBe('agent-1');
    expect(bindings).toEqual([
      {
        sourceKind: AgentCapabilityBindingSourceKind.PROJECT_CAPABILITY,
        projectCapabilityId: 'cap-skill-1',
        projectId: 'project-1',
      },
      {
        sourceKind: AgentCapabilityBindingSourceKind.PROJECT_CAPABILITY,
        projectCapabilityId: 'cap-mcp-1',
        projectId: 'project-1',
      },
    ]);
  });

  it('throws when capability is not an agent template', async () => {
    const useCase = new CreateAgentFromTemplateUseCase(
      { info: () => {} } as any,
      {
        findCachedByProjectAndCapability: async () => ({
          kind: CapabilityKind.SKILL,
          manifest: { files: [{ path: 'SKILL.md', content: 'x' }], scripts: [] },
        }),
      } as any,
      { execute: async () => ({ id: 'agent-1' }) } as any,
      { findAgentById: async () => ({ id: 'agent-1' }) } as any,
      { execute: async () => [] } as any,
    );

    await expect(
      useCase.execute({
        projectId: 'project-1' as never,
        capabilityId: 'cap-1',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
