import { describe, expect, it } from 'bun:test';
import { MessageService } from '@/server/lilka/messages/domain/services/message.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('MessageService (facade)', () => {
  it('delegates generateStream to GenerateStreamUseCase', async () => {
    const calls: string[] = [];
    const generateStreamUseCase: any = {
      execute: async function* (input: any) {
        calls.push(`generateStream:${input.taskId}`);
        yield { type: 'text-delta', textDelta: 'hello' } as any;
        return 'done';
      },
    };
    const updateMessageUseCase: any = { execute: async () => null };
    const getMessagesByTaskUseCase: any = { execute: async () => [] };

    const service = new MessageService(createPinoLoggerMock() as any, generateStreamUseCase, updateMessageUseCase, getMessagesByTaskUseCase);

    const generator = service.generateStream({
      taskId: 'task-1',
      userPrompt: 'hi',
      agentId: 'agent-1',
    });

    const chunks: any[] = [];
    let result = await generator.next();
    while (!result.done) {
      chunks.push(result.value);
      result = await generator.next();
    }

    expect(result.value).toBe('done');
    expect(chunks.length).toBe(1);
    expect(calls).toEqual(['generateStream:task-1']);
  });

  it('delegates updateMessage to UpdateMessageUseCase', async () => {
    let capturedInput: any = null;
    const updateMessageUseCase: any = {
      execute: async (input: any) => {
        capturedInput = input;
        return { id: input.messageId, content: input.content } as any;
      },
    };

    const service = new MessageService(createPinoLoggerMock() as any, { execute: async function* () {} } as any, updateMessageUseCase, {
      execute: async () => [],
    } as any);

    const result = await service.updateMessage({ messageId: 'm-1', content: 'new' });
    expect(capturedInput).toEqual({ messageId: 'm-1', content: 'new' });
    expect(result).toEqual({ id: 'm-1', content: 'new' } as any);
  });

  it('delegates getMessagesByTask to GetMessagesByTaskUseCase', async () => {
    let capturedTaskId = '';
    const getMessagesByTaskUseCase: any = {
      execute: async (taskId: string) => {
        capturedTaskId = taskId;
        return [{ id: 'msg-1' }] as any;
      },
    };

    const service = new MessageService(
      createPinoLoggerMock() as any,
      { execute: async function* () {} } as any,
      { execute: async () => null } as any,
      getMessagesByTaskUseCase,
    );

    const messages = await service.getMessagesByTask('task-1');
    expect(capturedTaskId).toBe('task-1');
    expect(messages).toEqual([{ id: 'msg-1' }] as any);
  });
});
