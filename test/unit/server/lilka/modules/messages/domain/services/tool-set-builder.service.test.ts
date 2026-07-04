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

    it('includes only spawn_subagent_team at root depth', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'spawn_subagent' } }, { tool: { name: 'file_read' } }];

      const result = service.extractPermittedNames(permissions as any, {
        currentDepth: 0,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).toEqual(['spawn_subagent_team', 'file_read']);
    });

    it('includes spawn_subagent for team leaders but not workers', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'spawn_subagent' } }];

      const leaderResult = service.extractPermittedNames(permissions as any, {
        currentDepth: 1,
        maxDepth: 3,
        subagentRole: 'team-leader',
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });
      expect(leaderResult).toEqual(['spawn_subagent']);

      const workerResult = service.extractPermittedNames(permissions as any, {
        currentDepth: 2,
        maxDepth: 3,
        subagentRole: 'worker',
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });
      expect(workerResult).toEqual([]);
    });

    it('filters subagent-only tools at root depth', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'send_notification' } }, { tool: { name: 'file_read' } }];

      const rootResult = service.extractPermittedNames(permissions as any, { currentDepth: 0 });
      expect(rootResult).toEqual(['file_read']);

      const subagentResult = service.subagentOnlyToolNames({ currentDepth: 1 });
      expect(subagentResult).toEqual(['send_notification']);
    });

    it('filters skill access tools from permitted names', () => {
      const service = createService();
      const permissions = [{ tool: { name: 'search_skills' } }, { tool: { name: 'read_skill' } }, { tool: { name: 'file_read' } }];

      const result = service.extractPermittedNames(permissions as any);

      expect(result).toEqual(['file_read']);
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
