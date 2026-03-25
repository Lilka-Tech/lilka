import { describe, expect, it } from 'bun:test';
import { SubagentExecutorService } from '@/server/modules/messages/domain/services/subagent-executor.service';

describe('SubagentExecutorService', () => {
  const mockAiPort = { getModelInstance: () => ({}) } as any;
  const mockToolRegistry = {
    get: (name: string) => {
      if (name === 'spawn_subagent' || name === 'spawn_subagent_team') {
        return { name, description: 'test', parametersSchema: {} };
      }
      return { name, description: 'test', parametersSchema: {}, execute: async () => 'result' };
    },
  } as any;
  const mockUserSettings = {
    queryUserSettings: async () => ({
      defaultTemperature: 0.7,
      defaultMaxTokens: 1000,
      defaultTopP: 1,
      defaultPresencePenalty: 0,
      defaultFrequencyPenalty: 0,
      defaultTimeout: 30000,
    }),
  } as any;

  const createService = () =>
    new SubagentExecutorService(mockAiPort, mockToolRegistry, mockUserSettings);

  describe('static properties', () => {
    it('has MAX_DEPTH of 3', () => {
      expect(SubagentExecutorService.MAX_DEPTH).toBe(3);
    });

    it('has SUBAGENT_TOOL_NAMES', () => {
      expect(SubagentExecutorService.SUBAGENT_TOOL_NAMES).toEqual([
        'spawn_subagent',
        'spawn_subagent_team',
      ]);
    });
  });

  describe('executeSubagentStream', () => {
    it('yields subagent-error when depth exceeds MAX_DEPTH', async () => {
      const service = createService();
      const parentAgent = {
        id: 'parent-1',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test',
        depth: 3,
      });

      const events: any[] = [];
      for await (const event of stream) {
        events.push(event);
      }

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe('subagent-error');
      expect(events[0].error).toContain('Maximum subagent depth');
    });

    it('yields subagent-start as first event when depth is valid', async () => {
      const service = createService();
      const parentAgent = {
        id: 'parent-1',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
        systemPrompt: 'test',
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test task',
        systemPrompt: 'You are a researcher',
        depth: 0,
      });

      // We can only test the first event reliably without mocking streamText
      const first = await stream.next();
      expect(first.done).toBe(false);
      expect(first.value).toMatchObject({
        type: 'subagent-start',
        depth: 0,
        role: 'You are a researcher',
      });
      expect((first.value as any).subagentId).toBeDefined();

      // Clean up - the stream will fail at streamText since model is mocked
      // This is expected in unit tests
      try {
        await stream.return('');
      } catch {
        // Expected
      }
    });
  });

  describe('buildTools', () => {
    it('excludes subagent tools at max depth', () => {
      const service = createService();
      const parentAgent = {
        toolPermissions: [
          { tool: { name: 'file_read' } },
          { tool: { name: 'spawn_subagent' } },
          { tool: { name: 'spawn_subagent_team' } },
        ],
      } as any;

      // Access private method via any cast
      const tools = (service as any).buildTools(parentAgent, 2);

      expect(tools.file_read).toBeDefined();
      expect(tools.spawn_subagent).toBeUndefined();
      expect(tools.spawn_subagent_team).toBeUndefined();
    });

    it('excludes spawn_subagent_team at depth > 0', () => {
      const service = createService();
      const parentAgent = {
        toolPermissions: [
          { tool: { name: 'spawn_subagent' } },
          { tool: { name: 'spawn_subagent_team' } },
        ],
      } as any;

      const tools = (service as any).buildTools(parentAgent, 1);

      expect(tools.spawn_subagent).toBeDefined();
      expect(tools.spawn_subagent_team).toBeUndefined();
    });

    it('includes both subagent tools at depth 0', () => {
      const service = createService();
      const parentAgent = {
        toolPermissions: [
          { tool: { name: 'spawn_subagent' } },
          { tool: { name: 'spawn_subagent_team' } },
        ],
      } as any;

      const tools = (service as any).buildTools(parentAgent, 0);

      expect(tools.spawn_subagent).toBeDefined();
      expect(tools.spawn_subagent_team).toBeDefined();
    });
  });
});
