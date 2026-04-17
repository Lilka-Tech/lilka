import { describe, expect, it } from 'bun:test';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderService', () => {
  const createService = () => new ToolSetBuilderService(createPinoLoggerMock() as any);

  describe('extractApprovalRequired', () => {
    it('collects tool names whose permission needsApproval=true', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_write' }, needsApproval: true },
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'git_commit' }, needsApproval: true },
      ];

      const result = service.extractApprovalRequired(permissions);

      expect(result.size).toBe(2);
      expect(result.has('file_write')).toBe(true);
      expect(result.has('git_commit')).toBe(true);
      expect(result.has('file_read')).toBe(false);
    });

    it('returns empty set when no permissions require approval', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'file_write' }, needsApproval: false },
      ];

      const result = service.extractApprovalRequired(permissions);
      expect(result.size).toBe(0);
    });

    it('skips permissions with null/undefined tool', () => {
      const service = createService();
      const permissions = [
        { tool: null, needsApproval: true },
        { tool: undefined, needsApproval: true } as any,
        { tool: { name: 'file_write' }, needsApproval: true },
      ];

      const result = service.extractApprovalRequired(permissions);
      expect(result.size).toBe(1);
      expect(result.has('file_write')).toBe(true);
    });
  });

  describe('extractPermittedNames', () => {
    it('returns all tool names when no filtering options', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'file_read' }, needsApproval: false },
        { tool: { name: 'file_write' }, needsApproval: false },
      ];

      const result = service.extractPermittedNames(permissions);
      expect(result).toEqual(['file_read', 'file_write']);
    });

    it('skips null tool permissions', () => {
      const service = createService();
      const permissions = [
        { tool: null, needsApproval: false },
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const result = service.extractPermittedNames(permissions);
      expect(result).toEqual(['file_read']);
    });

    it('filters subagent tools when max depth reached', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
        { tool: { name: 'file_read' }, needsApproval: false },
      ];

      const result = service.extractPermittedNames(permissions, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      // depth+1 >= maxDepth → spawn_subagent filtered
      expect(result).not.toContain('spawn_subagent');
      expect(result).toContain('file_read');
    });

    it('filters spawn_subagent_team when depth > 0', () => {
      const service = createService();
      const permissions = [
        { tool: { name: 'spawn_subagent_team' }, needsApproval: false },
        { tool: { name: 'spawn_subagent' }, needsApproval: false },
      ];

      const result = service.extractPermittedNames(permissions, {
        currentDepth: 1,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(result).not.toContain('spawn_subagent_team');
      expect(result).toContain('spawn_subagent');
    });
  });
});
