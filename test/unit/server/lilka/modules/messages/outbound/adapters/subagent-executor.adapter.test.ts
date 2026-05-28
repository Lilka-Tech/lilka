import { describe, expect, it } from 'bun:test';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SubagentExecutorAdapter', () => {
  const mockAiPort = { getModelInstance: () => ({}) } as any;
  const mockToolSetBuilder = {
    buildToolSet: () => ({}),
  } as any;
  const mockUserSettings = {
    defaultTemperature: 0.7,
    defaultMaxTokens: 1000,
    defaultTopP: 1,
    defaultPresencePenalty: 0,
    defaultFrequencyPenalty: 0,
    defaultTimeout: 30000,
  } as any;
  const mockProgressiveInstructions = {
    queryToolInstructions: async () => 'progressive tool instructions',
    querySkillInstructions: async () => 'progressive skill instructions',
  } as any;

  const createService = () => new SubagentExecutorAdapter(createPinoLoggerMock() as any, mockAiPort, mockToolSetBuilder, mockProgressiveInstructions);

  describe('static properties', () => {
    it('has MAX_DEPTH of 3', () => {
      expect(SubagentExecutorAdapter.MAX_DEPTH).toBe(3);
    });

    it('exposes SUBAGENT_TOOL_NAMES from shared constant', () => {
      expect([...SUBAGENT_TOOL_NAMES]).toEqual(['spawn_subagent', 'spawn_subagent_team']);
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
        systemPrompt: 'You are a test assistant',
        depth: 3,
        userSettings: mockUserSettings,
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
        name: 'ResearcherAgent',
        model: { id: 'model-1', name: 'test', provider: { name: 'openai', apiKey: 'key' } },
        toolPermissions: [],
        systemPrompt: 'You are a researcher',
      } as any;

      const stream = service.executeSubagentStream({
        parentAgent,
        model: parentAgent.model,
        prompt: 'test task',
        systemPrompt: 'You are a researcher',
        depth: 0,
        userSettings: mockUserSettings,
      });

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
        await stream.return({ text: '' } as any);
      } catch {
        // Expected
      }
    });
  });

  // buildTools tests moved to tool-set-builder.service.test.ts
});
