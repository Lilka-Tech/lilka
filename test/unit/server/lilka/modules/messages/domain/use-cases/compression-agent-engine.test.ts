import { describe, expect, it } from 'bun:test';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';

describe('delegated compression engine', () => {
  it('borrows only the conversation engine and keeps the compressor prompt and permissions', async () => {
    const compressor = {
      id: 'compressor',
      systemPrompt: 'Summarize evidence.',
      toolCallPermissions: [],
      executionSequence: [],
      model: null,
      acpOptions: { model: 'paid', mode: 'plan' },
      acpProvider: null,
    };
    const source = {
      id: 'source',
      lilkaFreeRouting: true,
      systemPrompt: 'Original user task.',
      toolCallPermissions: ['write-files'],
      model: { id: 'source-model' },
      executionSequence: [{ type: 'model', id: 'source-model' }],
      resolvedExecutionSequence: [{ type: 'model', entity: { id: 'source-model' } }],
    };
    let observed: any;
    const service = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
      agentService: { queryAgentById: async (id: string) => (id === 'compressor' ? compressor : source) },
      executeForAgent: async function* (_input: unknown, agent: unknown) {
        observed = agent;
        yield { type: 'text-delta', text: 'summary' };
        return '';
      },
    }) as GenerateConversationStreamUseCase;
    const stream = service.execute({
      agentId: 'compressor' as any,
      userPrompt: 'Compress this',
      lifecycleTrigger: 'child',
      hookActionPath: ['source', 'compressor'],
      compressionSourceAgentId: 'source' as any,
    });
    await stream.next();
    expect(observed).toMatchObject({
      systemPrompt: 'Summarize evidence.',
      toolCallPermissions: [],
      model: { id: 'source-model' },
      executionSequence: source.executionSequence,
      resolvedExecutionSequence: source.resolvedExecutionSequence,
      lilkaFreeRouting: true,
      acpOptions: null,
    });
    expect(compressor.model).toBeNull();
    expect(compressor.executionSequence).toEqual([]);
  });

  it('rejects inheritance outside a delegated Hook', async () => {
    const service = Object.assign(Object.create(GenerateConversationStreamUseCase.prototype), {
      agentService: { queryAgentById: async () => ({ id: 'compressor' }) },
    }) as GenerateConversationStreamUseCase;
    await expect(service.execute({ agentId: 'compressor' as any, userPrompt: 'test', compressionSourceAgentId: 'source' as any }).next()).rejects.toThrow(
      'requires a delegated Hook',
    );
  });
});
