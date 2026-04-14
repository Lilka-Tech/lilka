import { describe, expect, it } from 'bun:test';
import { GenerateStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-stream.use-case';
import { collectGeneratorResult } from '../../../../../../../utils/collect-generator-result';

describe('GenerateStreamUseCase', () => {
  it('builds model context without duplicating the current user prompt', async () => {
    const callOrder: string[] = [];

    const history = [{ role: 'assistant', content: 'previous answer' }];

    let capturedHistory: any[] = [];

    const logger = { info: () => {}, warn: () => {}, error: () => {} } as any;

    const useCase = new GenerateStreamUseCase(
      {
        parseUserPromptFilesParts: () => [{ type: 'text', text: 'new prompt' }],
        toModelMessages: (_currentPrompt: any, inputHistory: any[]) => {
          capturedHistory = inputHistory;
          return [
            { role: 'assistant', content: 'previous answer' },
            { role: 'user', content: 'new prompt' },
          ] as any;
        },
        mapGenerationSettings: () => ({ temperature: 0 }),
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return 'assistant output';
        },
      } as any,
      {
        getOrCreateDefault: async () => [{ defaultTemperature: 0 }, null],
      } as any,
      {
        getMessageHistory: async () => {
          callOrder.push('getMessageHistory');
          return history as any;
        },
        saveUserPrompt: async () => ({}),
        saveAssistantResponse: async () => {},
      } as any,
      {
        queryAgentById: async () => [{ id: 'agent-1', model: { name: 'test-model' } }, null],
      } as any,
      {
        queryCommandById: async () => [null],
      } as any,
      {
        findById: async () => [{ id: 'task-1', commandId: null }, null],
      } as any,
      {} as any,
      logger,
    );

    const { result } = await collectGeneratorResult(
      useCase.execute({
        taskId: 'task-1',
        userPrompt: 'new prompt',
        agentId: 'agent-1',
      }),
    );

    expect(result).toBe('assistant output');
    expect(capturedHistory).toEqual(history);
    expect(callOrder[0]).toBe('getMessageHistory');
  });

  it('throws when task is not found', async () => {
    const logger = { info: () => {}, warn: () => {}, error: () => {} } as any;
    const useCase = new GenerateStreamUseCase(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findById: async () => [null, new Error('not found')] } as any,
      {} as any,
      logger,
    );

    const generator = useCase.execute({
      taskId: 'missing',
      userPrompt: 'p',
      agentId: 'a',
    });

    expect(async () => {
      await generator.next();
    }).toThrow('Task missing not found');
  });
});
