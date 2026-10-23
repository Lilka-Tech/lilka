import { describe, expect, it } from 'bun:test';
import { ConversationCompactionService } from '@/server/lilka/messages/domain/services/conversation-compaction.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function message(id: string, text: string) {
  return {
    id,
    role: 'user',
    input: text,
    output: null,
    content: text,
    createdAt: new Date('2026-07-29T12:00:00.000Z'),
  } as any;
}

describe('ConversationCompactionService checkpoints', () => {
  it('uses the active immutable checkpoint as the source for the next summary', async () => {
    const appended: Array<Record<string, unknown>> = [];
    const activeCheckpoint = {
      id: 'checkpoint-1',
      ownerType: 'conversation',
      ownerId: 'conversation-id',
      version: 1,
      summary: 'legacy summary',
      tokensBefore: 10,
      createdAt: new Date('2026-07-28T12:00:00.000Z'),
    };
    const checkpoints = {
      append: async (input: Record<string, unknown>) => {
        appended.push(input);
        return { id: `checkpoint-${appended.length + 1}`, version: appended.length + 1, ...input };
      },
    };
    const service = new ConversationCompactionService(
      {
        estimateMessagesTokens: () => 12,
        estimateTextTokens: (text: string) => Math.ceil(text.length / 4),
      } as any,
      checkpoints as any,
      createPinoLoggerMock() as any,
    );

    const result = await service.compact({
      conversationId: activeCheckpoint.ownerId as any,
      existingCheckpoint: activeCheckpoint as any,
      messages: [message('message-1', 'new context')],
      agentModel: null,
    });

    expect(result?.summary).toContain('legacy summary');
    expect(result).toMatchObject({ id: 'checkpoint-2', version: 2 });
    expect(appended).toHaveLength(1);
    expect(appended[0]).toMatchObject({
      reason: 'conversation-context-window-fallback',
      sourceReferences: ['message:message-1'],
      tokensBefore: 22,
    });
  });

  it('stores the Hook agent summary verbatim instead of regenerating or truncating it', async () => {
    const service = new ConversationCompactionService(
      { estimateMessagesTokens: () => 20, estimateTextTokens: () => 10 } as any,
      { append: async (input: Record<string, unknown>) => ({ id: 'checkpoint', ...input }) } as any,
      createPinoLoggerMock() as any,
    );
    const result = await service.compact({
      conversationId: 'conversation-id' as any,
      existingCheckpoint: null,
      messages: [message('message-1', 'source')],
      compressionSummary: 'Verified agent summary',
      agentModel: {
        doGenerate: () => {
          throw new Error('should not regenerate');
        },
      } as any,
    });
    expect(result).toMatchObject({ summary: 'Verified agent summary', reason: 'conversation-context-window', sourceReferences: ['message:message-1'] });
  });

  it('records a failed summary attempt before the fallback checkpoint', async () => {
    const appended: Array<Record<string, unknown>> = [];
    const service = new ConversationCompactionService(
      {
        estimateMessagesTokens: () => 12,
        estimateTextTokens: (text: string) => Math.ceil(text.length / 4),
      } as any,
      {
        append: async (input: Record<string, unknown>) => {
          appended.push(input);
          return { id: `checkpoint-${appended.length}`, version: appended.length, ...input };
        },
      } as any,
      createPinoLoggerMock() as any,
    );

    await service.compact({
      conversationId: 'conversation-id' as any,
      existingCheckpoint: null,
      messages: [message('message-1', 'new context')],
      agentModel: {
        specificationVersion: 'v3',
        provider: 'test',
        modelId: 'failing-model',
        supportedUrls: {},
        doGenerate: async () => {
          throw new Error('provider unavailable');
        },
        doStream: async () => {
          throw new Error('provider unavailable');
        },
      } as any,
    });

    expect(appended.map((checkpoint) => checkpoint.status ?? 'completed')).toEqual(['failed', 'completed']);
    expect(appended[0]).toMatchObject({ reason: 'conversation-summary-agent-model-failed' });
    expect(appended[1]).toMatchObject({ reason: 'conversation-context-window-fallback' });
  });
});

describe('ConversationCompactionService focus instruction', () => {
  function serviceCapturingPrompt() {
    const service = new ConversationCompactionService(
      {
        estimateMessagesTokens: () => 12,
        estimateTextTokens: (text: string) => Math.ceil(text.length / 4),
      } as any,
      { append: async (input: Record<string, unknown>) => ({ id: 'checkpoint-1', version: 1, ...input }) } as any,
      createPinoLoggerMock() as any,
    );
    const capturedPrompts: string[] = [];
    const model = {
      specificationVersion: 'v3',
      provider: 'test',
      modelId: 'echo-model',
      supportedUrls: {},
      doGenerate: async (options: any) => {
        const promptText = options.prompt
          .flatMap((entry: any) => (Array.isArray(entry.content) ? entry.content.map((part: any) => part.text ?? '') : [entry.content ?? '']))
          .join('');
        capturedPrompts.push(promptText);
        return {
          content: [{ type: 'text', text: 'summary text' }],
          finishReason: 'stop',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          warnings: [],
        };
      },
      doStream: async () => {
        throw new Error('not used');
      },
    } as any;
    return { service, capturedPrompts, model };
  }

  it('appends a focus block after the task prompt when a focus instruction is provided', async () => {
    const { service, capturedPrompts, model } = serviceCapturingPrompt();

    await service.compact({
      conversationId: 'conversation-id' as any,
      existingCheckpoint: null,
      messages: [message('message-1', 'new context')],
      agentModel: model,
      compressionTaskPrompt: 'Base task instructions',
      focusInstruction: 'Foque na fase de testes de smoke',
    });

    expect(capturedPrompts).toHaveLength(1);
    const prompt = capturedPrompts[0]!;
    expect(prompt).toContain('Base task instructions');
    expect(prompt).toContain('Foque na fase de testes de smoke');
    // Focus block appears after the base task prompt.
    expect(prompt.indexOf('Base task instructions')).toBeLessThan(prompt.indexOf('Foque na fase de testes de smoke'));
  });

  it('omits the focus block when the focus instruction is empty or whitespace', async () => {
    const { service, capturedPrompts, model } = serviceCapturingPrompt();

    await service.compact({
      conversationId: 'conversation-id' as any,
      existingCheckpoint: null,
      messages: [message('message-1', 'new context')],
      agentModel: model,
      compressionTaskPrompt: 'Base task instructions',
      focusInstruction: '   ',
    });

    const prompt = capturedPrompts[0]!;
    expect(prompt).toContain('Base task instructions');
    expect(prompt).not.toContain('Focus for this compaction');
  });
});

describe('ConversationCompactionService hook output metadata', () => {
  async function compactWith(compressionMeta?: Record<string, unknown>, compressionSummary: string | undefined = 'Verified agent summary') {
    const appended: Array<Record<string, any>> = [];
    const service = new ConversationCompactionService(
      { estimateMessagesTokens: () => 20, estimateTextTokens: () => 10 } as any,
      {
        append: async (input: Record<string, unknown>) => {
          appended.push(input);
          return { id: 'checkpoint', ...input };
        },
      } as any,
      createPinoLoggerMock() as any,
    );
    await service.compact({
      conversationId: 'conversation-id' as any,
      existingCheckpoint: null,
      messages: [message('message-1', 'source')],
      compressionSummary,
      compressionMeta,
      agentModel: null,
      modelMetadata: { backend: 'model' },
    });
    return appended;
  }

  it('records validated compression output metadata on the checkpoint modelMetadata', async () => {
    const [checkpoint] = await compactWith({ outputChars: 22, providerHint: 'agent' });
    expect(checkpoint!.modelMetadata).toMatchObject({
      backend: 'model',
      compressionPromptVersion: 'conversation-compaction/v1',
      compressionOutputMeta: { outputChars: 22, providerHint: 'agent' },
    });
    expect(checkpoint!.summary).toBe('Verified agent summary');
  });

  it('omits the metadata when absent, empty, or when the summary was generated locally instead of by the hook', async () => {
    expect((await compactWith(undefined))[0]!.modelMetadata).not.toHaveProperty('compressionOutputMeta');
    expect((await compactWith({}))[0]!.modelMetadata).not.toHaveProperty('compressionOutputMeta');
    const generated = await compactWith({ outputChars: 1 }, '');
    expect(generated.at(-1)!.modelMetadata).not.toHaveProperty('compressionOutputMeta');
  });
});
