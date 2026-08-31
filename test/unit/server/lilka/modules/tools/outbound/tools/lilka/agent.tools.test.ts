import { describe, expect, it, mock } from 'bun:test';
import { AgentTools } from '@/server/lilka/tools/outbound/tools/lilka/agent.tools';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

function createAgentTools() {
  const registeredTools = new Map<string, any>();
  const registryDefinitions = new Map<string, any>();
  const registry = {
    register: mock((name: string, definition: any) => registeredTools.set(name, definition)),
    get: mock((name: string) => registryDefinitions.get(name)),
  };
  const createAgentUseCase = {
    execute: mock(async () => ({
      id: 'agent-1',
      name: 'Tool-aware agent',
      toolCallPermissions: [{ id: 'permission-1' }, { id: 'permission-2' }],
    })),
  };
  const queryToolsUseCase = {
    execute: mock(async () => [
      {
        id: 'tool-1',
        name: 'file_read',
        description: 'Read files from disk.',
        source: 'internal',
        groupId: 'group-1',
        group: { id: 'group-1', name: 'System', slug: 'system', icon: null },
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute file path to read.' },
          },
        },
      },
    ]),
  };

  registryDefinitions.set('file_read', {
    name: 'file_read',
    description: 'Read UTF-8 text from a local workspace file by absolute path.',
    parametersSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path of the file to inspect.' },
      },
    },
  });

  const tools = new AgentTools(
    registry as any,
    { execute: mock(async () => []) } as any,
    { execute: mock(async () => null) } as any,
    queryToolsUseCase as any,
    createAgentUseCase as any,
    { execute: mock(async () => null) } as any,
    { execute: mock(async () => null) } as any,
    { mapAgentSummary: mock((agent: any) => agent) } as any,
  );

  tools.registerAll();

  return { registeredTools, createAgentUseCase, queryToolsUseCase };
}

describe('AgentTools', () => {
  it('creates an agent with selected tool permissions', async () => {
    const { registeredTools, createAgentUseCase } = createAgentTools();

    const result = await registeredTools.get('create_agent').execute({
      name: 'Tool-aware agent',
      description: 'Uses selected tools.',
      systemPrompt: 'Use only the granted tools when they are relevant.',
      toolIds: ['tool-1', 'tool-1', 'tool-2'],
    });

    expect(createAgentUseCase.execute).toHaveBeenCalledWith({
      name: 'Tool-aware agent',
      description: 'Uses selected tools.',
      systemPrompt: 'Use only the granted tools when they are relevant.',
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
        { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-2' },
      ],
    });
    expect(result.grantedToolCount).toBe(2);
  });

  it('lists assignable tools with registry descriptions and parameter hints', async () => {
    const { registeredTools, queryToolsUseCase } = createAgentTools();

    const result = await registeredTools.get('list_tools').execute({ query: 'file', limit: 10 });

    expect(queryToolsUseCase.execute).toHaveBeenCalledWith();
    expect(result).toEqual({
      query: 'file',
      total: 1,
      returned: 1,
      tools: [
        {
          id: 'tool-1',
          name: 'file_read',
          description: 'Read UTF-8 text from a local workspace file by absolute path.',
          group: 'system',
          parameterHints: ['path: Absolute path of the file to inspect.'],
        },
      ],
    });
  });

  it('creates migrated agents inside the active project scope', async () => {
    const { registeredTools, createAgentUseCase } = createAgentTools();

    await registeredTools.get('create_agent').execute({
      name: 'Imported reviewer',
      description: 'Imported project reviewer.',
      systemPrompt: 'Review this project.',
      __activeProjectId: 'project-1',
    });

    expect(createAgentUseCase.execute).toHaveBeenCalledWith({
      name: 'Imported reviewer',
      description: 'Imported project reviewer.',
      systemPrompt: 'Review this project.',
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: 'project-1',
    });
  });
});
