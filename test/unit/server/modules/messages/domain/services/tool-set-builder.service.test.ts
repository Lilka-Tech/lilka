import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/modules/messages/domain/services/tool-set-builder.service';
import { SubagentExecutorService } from '@/server/modules/messages/domain/services/subagent-executor.service';

describe('ToolSetBuilderService', () => {
  const mockToolRegistry = {
    get: (name: string) => {
      if (name === 'spawn_subagent' || name === 'spawn_subagent_team') {
        return { name, description: 'test', parametersSchema: {} };
      }
      if (name === 'schema_only') {
        return { name, description: 'schema-only tool', parametersSchema: {} };
      }
      if (name === 'unknown_tool') {
        return undefined;
      }
      return { name, description: 'test', parametersSchema: {}, execute: async () => 'result' };
    },
  } as any;

  const createService = () => new ToolSetBuilderService(mockToolRegistry);

  describe('buildToolSet', () => {
    it('excludes subagent tools at max depth', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
        { tool: { name: 'spawn_subagent_team' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions, {
        currentDepth: 2,
        maxDepth: SubagentExecutorService.MAX_DEPTH,
        subagentToolNames: SubagentExecutorService.SUBAGENT_TOOL_NAMES,
      });

      expect(tools.file_read).toBeDefined();
      expect(tools.spawn_subagent).toBeUndefined();
      expect(tools.spawn_subagent_team).toBeUndefined();
    });

    it('excludes spawn_subagent_team at depth > 0', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
        { tool: { name: 'spawn_subagent_team' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions, {
        currentDepth: 1,
        maxDepth: SubagentExecutorService.MAX_DEPTH,
        subagentToolNames: SubagentExecutorService.SUBAGENT_TOOL_NAMES,
      });

      expect(tools.spawn_subagent).toBeDefined();
      expect(tools.spawn_subagent_team).toBeUndefined();
    });

    it('includes both subagent tools at depth 0', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
        { tool: { name: 'spawn_subagent_team' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions, {
        currentDepth: 0,
        maxDepth: SubagentExecutorService.MAX_DEPTH,
        subagentToolNames: SubagentExecutorService.SUBAGENT_TOOL_NAMES,
      });

      expect(tools.spawn_subagent).toBeDefined();
      expect(tools.spawn_subagent_team).toBeDefined();
    });

    it('skips permissions with no tool name', () => {
      const service = createService();
      const permissions = [
        { tool: null, needsApproval: false },
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);

      expect(Object.keys(tools)).toHaveLength(1);
      expect(tools.file_read).toBeDefined();
    });

    // --- New edge cases ---

    it('builds tools with needsApproval flag', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_write' }, needsApproval: true },
      ];

      const tools = service.buildToolSet(permissions);
      expect(tools.file_write).toBeDefined();
    });

    it('handles tools without execute function (schema-only)', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'schema_only' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);
      expect(tools.schema_only).toBeDefined();
    });

    it('handles empty permissions array', () => {
      const service = createService();
      const tools = service.buildToolSet([]);
      expect(Object.keys(tools)).toHaveLength(0);
    });

    it('skips tools not found in registry', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'unknown_tool' }, needsApproval: false },
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);
      expect(tools.unknown_tool).toBeUndefined();
      expect(tools.file_read).toBeDefined();
    });

    it('skips permissions with undefined tool', () => {
      const service = createService();
      const permissions = [
        { tool: undefined, needsApproval: false } as any,
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const tools = service.buildToolSet(permissions);
      expect(Object.keys(tools)).toHaveLength(1);
    });

    it('defaults currentDepth to 0 and maxDepth to 3 when options omit them', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
        { tool: { name: 'spawn_subagent_team' }, needsApproval: false },
      ];

      // With default depth 0 and maxDepth 3, both should be included
      const tools = service.buildToolSet(permissions, {
        subagentToolNames: SubagentExecutorService.SUBAGENT_TOOL_NAMES,
      });

      expect(tools.spawn_subagent).toBeDefined();
      expect(tools.spawn_subagent_team).toBeDefined();
    });

    it('builds without options (no subagent filtering)', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'file_write' }, needsApproval: true },
      ];

      const tools = service.buildToolSet(permissions);
      expect(tools.file_read).toBeDefined();
      expect(tools.file_write).toBeDefined();
    });
  });
});
