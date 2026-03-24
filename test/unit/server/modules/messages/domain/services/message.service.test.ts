import { describe, expect, it } from 'bun:test';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { collectGeneratorResult } from '../../../../../../utils/collect-generator-result';

describe('MessageService.generateStream', () => {
  it('builds model context without duplicating the current user prompt', async () => {
    const callOrder: string[] = [];

    const history = [{ role: 'assistant', content: 'previous answer' }];

    const messageRepositoryMock = {
      create: (data: any) => data,
      save: async (data: any) => {
        callOrder.push('save');
        return data;
      },
      find: async () => {
        callOrder.push('find');
        return history as any;
      },
    };

    let capturedHistory: any[] = [];

    const service = new MessageService(
      messageRepositoryMock as any,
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
        queryUserSettings: async () => ({ defaultTemperature: 0 }),
      } as any,
    );

    const { result } = await collectGeneratorResult(
      service.generateStream(
        {
          model: 'test-model',
        } as any,
        {
          userPrompt: 'new prompt',
          conversationId: 'conversation-1',
        },
      ),
    );

    expect(result).toBe('assistant output');
    expect(capturedHistory).toEqual(history);
    expect(callOrder[0]).toBe('find');
  });
});
