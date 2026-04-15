import { describe, expect, it } from 'bun:test';
import { SubagentExecutorService } from '@/server/lilka/messages/domain/services/subagent-executor.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SubagentExecutorService', () => {
  const mockAiPort = { getModelInstance: () => ({}) } as any;
  const mockToolSetBuilder = {
    buildToolSet: () => ({}),
  } as any;
  const mockMessageMapper = {
    mapGenerationSettings: () => ({
      temperature: 0.7,
      maxTokens: 1000,
      topP: 1,
      presencePenalty: 0,
      frequencyPenalty: 0,
      timeout: 30000,
    }),
  } as any;
  const mockUserSettings = {
    getOrCreateUserSettings: async () => ({
      defaultTemperature: 0.7,
      defaultMaxTokens: 1000,
      defaultTopP: 1,
      defaultPresencePenalty: 0,
      defaultFrequencyPenalty: 0,
      defaultTimeout: 30000,
    }),
  } as any;

  const createService = () =>
    new SubagentExecutorService(
      createPinoLoggerMock() as any,
      mockAiPort,
      mockToolSetBuilder,
      mockMessageMapper,
      mockUserSettings,
    );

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

  // buildTools tests moved to tool-set-builder.service.test.ts
});
