import { describe, expect, it, mock } from 'bun:test';
import { AgentLilkaFreeDefaultService } from '@/server/lilka/agents/domain/services/agent-lilka-free-default.service';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

const facade = {
  id: 'facade-id',
  name: 'Lilka Free',
  interactionKind: 'generative' as const,
  provider: { name: 'custom-models' },
};
const groq = {
  id: 'groq-id',
  name: 'llama',
  interactionKind: 'generative' as const,
  provider: { name: 'groq', apiKey: 'key' },
};

describe('AgentLilkaFreeDefaultService', () => {
  it('returns Lilka Free when the remote HTTP pool has resources and the draft has no backend', async () => {
    const service = new AgentLilkaFreeDefaultService({ findAll: mock(async () => [facade, groq]) } as any);
    const sequence = await service.defaultExecutionSequenceIfEligible({
      type: AgentType.INTERNAL,
      executionSequence: [],
    });
    expect(sequence).toEqual([{ type: 'model', id: 'facade-id' }]);
  });

  it('skips when only local or non-curated providers exist', async () => {
    const localOllama = {
      id: 'ollama-id',
      name: 'llama3.3',
      interactionKind: 'generative' as const,
      pricePerMTokensIn: 0,
      pricePerMTokensOut: 0,
      provider: { name: 'ollama', baseUrl: 'http://localhost:11434/v1' },
    };
    const service = new AgentLilkaFreeDefaultService({ findAll: mock(async () => [facade, localOllama]) } as any);
    const sequence = await service.defaultExecutionSequenceIfEligible({
      type: AgentType.INTERNAL,
      executionSequence: [],
    });
    expect(sequence).toBeUndefined();
  });

  it('skips when the agent already has an execution sequence', async () => {
    const service = new AgentLilkaFreeDefaultService({ findAll: mock(async () => [facade, groq]) } as any);
    const sequence = await service.defaultExecutionSequenceIfEligible({
      executionSequence: [{ type: 'model', id: 'other' }],
    });
    expect(sequence).toBeUndefined();
  });

  it('skips System 1 agents even when executionSequence is empty', async () => {
    const service = new AgentLilkaFreeDefaultService({ findAll: mock(async () => [facade, groq]) } as any);
    const sequence = await service.defaultExecutionSequenceIfEligible({
      type: AgentType.INTERNAL,
      cognitiveKind: AgentCognitiveKind.SYSTEM_1,
      executionSequence: [],
    });
    expect(sequence).toBeUndefined();
  });
});
