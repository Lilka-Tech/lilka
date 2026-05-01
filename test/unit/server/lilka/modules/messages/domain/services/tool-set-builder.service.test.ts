import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderService', () => {
  const createService = () => new ToolSetBuilderService(createPinoLoggerMock() as any);

  describe('extractPermittedNames', () => {
    it('returns all tool names when no filtering options', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'file_write' } }];

      const result = service.extractPermittedNames(permissions);
      expect(result).toEqual(['file_read', 'file_write']);
    });

    it('skips null tool permissions', () => {
      const service = createService();
      const permissions = [{ tool: null }, { tool: { name: 'file_read' } }];

      const result = service.extractPermittedNames(permissions);
      expect(result).toEqual(['file_read']);
    });

    it('filters subagent tools when max depth reached', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'file_read' } }];

      const result = service.extractPermittedNames(permissions, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).not.toContain('spawn_subagent');
      expect(result).toContain('file_read');
    });

    it('filters spawn_subagent_team when depth > 0', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'spawn_subagent' } }];

      const result = service.extractPermittedNames(permissions, {
        currentDepth: 1,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).not.toContain('spawn_subagent_team');
      expect(result).toContain('spawn_subagent');
    });
  });

  describe('extractPermittedMcpNames', () => {
    it('returns attached MCP names', () => {
      const service = createService();
      const permissions = [{ mcp: { name: 'fetch' } }, { mcp: { name: 'github' } }];

      const result = service.extractPermittedMcpNames(permissions);

      expect(result).toEqual(['fetch', 'github']);
    });

    it('skips empty MCP permissions', () => {
      const service = createService();
      const permissions = [{ mcp: null }, { mcp: undefined } as any, { mcp: { name: 'fetch' } }];

      const result = service.extractPermittedMcpNames(permissions);

      expect(result).toEqual(['fetch']);
    });
  });
});
