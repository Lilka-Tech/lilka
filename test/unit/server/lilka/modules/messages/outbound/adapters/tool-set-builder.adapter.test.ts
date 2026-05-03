import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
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
    return new ToolSetBuilderAdapter(createPinoLoggerMock() as any, domainService, discoveryBuilder);
  };

  describe('buildToolSet', () => {
    it('returns the discovery tools sent to the model up front', () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'file_write' } }];

      const tools = adapter.buildToolSet(permissions) as Record<string, unknown>;
      const keys = Object.keys(tools);

      expect(keys).toHaveLength(4);
      expect(keys).toContain('search_tools');
      expect(keys).toContain('execute_tool');
      expect(keys).toContain('find_mcp');
      expect(keys).toContain('execute_mcp');
    });

    it('does not include original tool names in the toolset', () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'git_status' } }, { tool: { name: 'search_skills' } }];

      const tools = adapter.buildToolSet(permissions) as Record<string, unknown>;

      expect(tools.file_read).toBeUndefined();
      expect(tools.git_status).toBeUndefined();
      expect(tools.search_skills).toBeUndefined();
    });

    it('handles empty permissions — still returns the meta-tools', () => {
      const adapter = createAdapter();
      const tools = adapter.buildToolSet([]) as Record<string, unknown>;
      expect(Object.keys(tools)).toHaveLength(4);
    });

    it('filters null/undefined tool permissions', () => {
      const adapter = createAdapter();
      const permissions = [{ tool: null }, { tool: undefined } as any, { tool: { name: 'file_read' } }];

      const tools = adapter.buildToolSet(permissions) as Record<string, unknown>;
      expect(Object.keys(tools)).toHaveLength(4);
    });

    it('still handles subagent tools with depth filtering', () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'file_read' } }];

      const tools = adapter.buildToolSet(permissions, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      }) as Record<string, unknown>;

      expect(Object.keys(tools)).toContain('search_tools');
      expect(Object.keys(tools)).toContain('execute_tool');
      expect(Object.keys(tools)).toContain('find_mcp');
      expect(Object.keys(tools)).toContain('execute_mcp');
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
