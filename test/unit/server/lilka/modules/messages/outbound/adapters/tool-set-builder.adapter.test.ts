import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderAdapter', () => {
  const createAdapter = () => {
    const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
    const discoveryService: any = {
      search: () => [],
      execute: async () => ({}),
      findMcp: () => [],
      executeMcp: async () => ({}),
    };
    const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService);
    const definition = (name: string) => ({
      name,
      description: `${name} description`,
      parametersSchema: { type: 'object', properties: {} },
    });
    const workspaceDispatcher: any = {
      getSchema: (name: string) => (name.startsWith('file_') || name.startsWith('spawn_') ? definition(name) : undefined),
      has: (name: string) => name.startsWith('file_') || name.startsWith('spawn_'),
      execute: async () => ({}),
    };
    const toolRegistry: any = {
      get: (name: string) => (name === 'git_status' ? definition(name) : undefined),
    };
    return new ToolSetBuilderAdapter(
      createPinoLoggerMock() as any,
      domainService,
      discoveryBuilder,
      toolRegistry,
      workspaceDispatcher,
      discoveryService,
    );
  };

  describe('buildToolSet', () => {
    it('returns direct tools when the agent uses direct tool mode', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'file_write' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;
      const keys = Object.keys(tools);

      expect(keys).toEqual(['file_read', 'file_write']);
    });

    it('returns discovery tools in progressive tool mode', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'git_status' } }, { tool: { name: 'search_skills' } }];

      const tools = (await adapter.buildToolSet(permissions as any, { toolUseMode: AgentCapabilityMode.PROGRESSIVE })) as Record<string, unknown>;

      expect(Object.keys(tools)).toEqual(['search_tools', 'execute_tool', 'find_mcp', 'execute_mcp']);
      expect(tools.file_read).toBeUndefined();
      expect(tools.git_status).toBeUndefined();
      expect(tools.search_skills).toBeUndefined();
    });

    it('handles empty permissions without exposing tools', async () => {
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([])) as Record<string, unknown>;
      expect(Object.keys(tools)).toHaveLength(0);
    });

    it('filters null/undefined tool permissions', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: null }, { tool: undefined } as any, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;
      expect(Object.keys(tools)).toEqual(['file_read']);
    });

    it('still handles subagent tools with depth filtering', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      })) as Record<string, unknown>;

      expect(Object.keys(tools)).toEqual(['file_read']);
    });

    it('accepts args, arguments and parameters aliases for executable discovery tools', () => {
      const discoveryService: any = {
        search: () => [],
        execute: async () => ({}),
        findMcp: () => [],
        executeMcp: async () => ({}),
      };
      const builder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService) as any;

      expect(builder.extractToolArgs({ args: { query: 'args' } })).toEqual({ query: 'args' });
      expect(builder.extractToolArgs({ arguments: { query: 'arguments' } })).toEqual({ query: 'arguments' });
      expect(builder.extractToolArgs({ parameters: { query: 'parameters' } })).toEqual({ query: 'parameters' });
    });
  });
});
