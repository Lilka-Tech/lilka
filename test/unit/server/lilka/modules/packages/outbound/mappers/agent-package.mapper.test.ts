import { describe, expect, it } from 'bun:test';
import { AgentPackageMapper } from '@/server/lilka/packages/outbound/mappers/agent-package.mapper';
import { AgentCapabilityBindingSource } from '@/server/shared/enums/agents/agent-capability-binding-source.enum';

const mapper = new AgentPackageMapper();

describe('AgentPackageMapper', () => {
  it('maps AgentEntity to PackageAgent', () => {
    const entity = {
      id: 'agent-1',
      name: 'Turbo',
      description: 'A fast agent',
      systemPrompt: 'You are Turbo',
      temperature: 0.4,
      maxTokens: 2000,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      model: {
        id: 'model-1',
        name: 'gpt-4o',
        provider: {
          id: 'prov-1',
          name: 'openai',
          baseUrl: 'https://api.openai.com',
          apiKey: 'sk-secret',
        },
      },
      toolPermissions: [
        {
          agentId: 'agent-1',
          toolId: 'tool-1',
          tool: { id: 'tool-1', name: 'read_file' },
        },
        {
          agentId: 'agent-1',
          toolId: 'tool-2',
          tool: { id: 'tool-2', name: 'git_commit' },
        },
      ],
      skills: [
        {
          id: 'skill-1',
          name: 'Coding',
          description: 'Coding skill',
          group: null,
          files: [],
        },
      ],
    } as any;

    const result = mapper.toPackageAgent(entity);

    expect(result.name).toBe('Turbo');
    expect(result.systemPrompt).toBe('You are Turbo');
    expect(result.temperature).toBe(0.4);
    expect(result.maxTokens).toBe(2000);
    expect(result.modelRef).toEqual({
      providerName: 'openai',
      modelName: 'gpt-4o',
    });
    expect(result.toolRefs).toEqual([{ toolName: 'read_file' }, { toolName: 'git_commit' }]);
    expect(result.skillRefs).toEqual(['Coding']);
    expect(result).not.toHaveProperty('id');
    expect(result).not.toHaveProperty('model');
  });

  it('exports capability bindings and keeps skillRefs for compatibility', () => {
    const entity = {
      id: 'agent-3',
      name: 'Bound',
      description: 'Bound agent',
      systemPrompt: 'Hello',
      temperature: null,
      maxTokens: null,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      model: null,
      toolCallPermissions: [],
      skills: [],
      capabilityBindings: [
        { sourceKind: AgentCapabilityBindingSource.LOCAL_SKILL, skillRef: 'Coding' },
        { sourceKind: AgentCapabilityBindingSource.LOCAL_MCP, mcpRef: 'github' },
      ],
    } as any;

    const result = mapper.toPackageAgent(entity);

    expect(result.capabilityBindings).toEqual([
      { sourceKind: AgentCapabilityBindingSource.LOCAL_SKILL, skillRef: 'Coding' },
      { sourceKind: AgentCapabilityBindingSource.LOCAL_MCP, mcpRef: 'github' },
    ]);
    expect(result.skillRefs).toEqual(['Coding']);
  });

  it('maps null model to null modelRef', () => {
    const entity = {
      id: 'agent-2',
      name: 'No Model',
      description: 'Agent without model',
      systemPrompt: 'Hello',
      temperature: null,
      maxTokens: null,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      model: null,
      toolPermissions: [],
      skills: [],
    } as any;

    const result = mapper.toPackageAgent(entity);
    expect(result.modelRef).toBeNull();
  });
});
