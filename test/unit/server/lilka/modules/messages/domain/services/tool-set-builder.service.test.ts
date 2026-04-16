import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderService', () => {
  const mockDiscovery = {
    search: (_query: string, _includeSchema: boolean, _permissions: string[]) => [],
    execute: async (_name: string, _args: any, _permissions: string[]) => ({}),
  } as any;

  const createService = () => new ToolSetBuilderService(createPinoLoggerMock() as any, mockDiscovery);

  describe('buildToolSet', () => {
    it('returns exactly two tools: search_tools and execute_tool', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'file_write' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);
      const keys = Object.keys(tools);

      expect(keys).toHaveLength(2);
      expect(keys).toContain('search_tools');
      expect(keys).toContain('execute_tool');
    });

    it('does not include original tool names in the toolset', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'git_status' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);

      expect(tools.file_read).toBeUndefined();
      expect(tools.git_status).toBeUndefined();
    });

    it('handles empty permissions — still returns the two meta-tools', () => {
      const service = createService();
      const tools = service.buildToolSet([]);
      expect(Object.keys(tools)).toHaveLength(2);
    });

    it('filters null/undefined tool permissions', () => {
      const service = createService();
      const permissions = [
        { tool: null, needsApproval: false },
        { tool: undefined, needsApproval: false } as any,
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);
      expect(Object.keys(tools)).toHaveLength(2);
    });

    it('still handles subagent tools with depth filtering', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
        { tool: { name: 'spawn_subagent_team' }, needsApproval: false },
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(Object.keys(tools)).toContain('search_tools');
      expect(Object.keys(tools)).toContain('execute_tool');
    });
  });
});
