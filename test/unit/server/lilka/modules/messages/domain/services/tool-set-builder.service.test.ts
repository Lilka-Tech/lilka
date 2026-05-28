import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderService', () => {
  const createService = () => new ToolSetBuilderService(createPinoLoggerMock() as any);

  describe('extractPermittedNames', () => {
    it('returns all tool names when no filtering options', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'file_write' } }];

      const result = service.extractPermittedNames(permissions as any);
      expect(result).toEqual(['file_read', 'file_write']);
    });

    it('skips null tool permissions', () => {
      const service = createService();
      const permissions = [{ tool: null }, { tool: { name: 'file_read' } }];

      const result = service.extractPermittedNames(permissions as any);
      expect(result).toEqual(['file_read']);
    });

    it('filters subagent tools when max depth reached', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'file_read' } }];

      const result = service.extractPermittedNames(permissions as any, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).not.toContain('spawn_subagent');
      expect(result).toContain('file_read');
    });

    it('keeps subagent tools out of the regular permitted tool list', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'spawn_subagent' } }];

      const result = service.extractPermittedNames(permissions as any, {
        currentDepth: 1,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).not.toContain('spawn_subagent_team');
      expect(result).not.toContain('spawn_subagent');
    });
  });

  describe('extractSubagentNames', () => {
    it('returns allowed subagent tools separately from regular tools', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'spawn_subagent' } }, { tool: { name: 'file_read' } }];

      const result = service.extractSubagentNames(permissions as any, {
        currentDepth: 0,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).toEqual(['spawn_subagent_team', 'spawn_subagent']);
    });

    it('filters spawn_subagent_team below the root depth', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'spawn_subagent' } }];

      const result = service.extractSubagentNames(permissions as any, {
        currentDepth: 1,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).toEqual(['spawn_subagent']);
    });
  });

  describe('extractPermittedMcpNames', () => {
    it('returns attached MCP names', () => {
      const service = createService();
      const permissions = [{ mcp: { name: 'fetch' } }, { mcp: { name: 'github' } }];

      const result = service.extractPermittedMcpNames(permissions as any);

      expect(result).toEqual(['fetch', 'github']);
    });

    it('skips empty MCP permissions', () => {
      const service = createService();
      const permissions = [{ mcp: null }, { mcp: undefined } as any, { mcp: { name: 'fetch' } }];

      const result = service.extractPermittedMcpNames(permissions as any);

      expect(result).toEqual(['fetch']);
    });
  });
});
