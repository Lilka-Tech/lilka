import { describe, expect, it, mock } from 'bun:test';
import { AgentLilkaFreeDefaultService } from '@/server/lilka/agents/domain/services/agent-lilka-free-default.service';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const facade = { id: 'facade-id', name: 'Lilka Free', provider: { name: ProviderName.LILKA_FREE } };
const groq = { id: 'groq-id', name: 'llama', provider: { name: 'groq', apiKey: 'key' } };

describe('AgentLilkaFreeDefaultService', () => {
  it('returns Lilka Free when the pool has resources and the draft has no backend', async () => {
    const service = new AgentLilkaFreeDefaultService({ findAll: mock(async () => [facade, groq]) } as any, { find: mock(async () => []) } as any);
    const sequence = await service.defaultExecutionSequenceIfEligible({ type: AgentType.INTERNAL, executionSequence: [] });
    expect(sequence).toEqual([{ type: 'model', id: 'facade-id' }]);
  });

  it('skips when the agent already has an execution sequence', async () => {
    const service = new AgentLilkaFreeDefaultService({ findAll: mock(async () => [facade, groq]) } as any, { find: mock(async () => []) } as any);
    const sequence = await service.defaultExecutionSequenceIfEligible({
      executionSequence: [{ type: 'model', id: 'other' }],
    });
    expect(sequence).toBeUndefined();
  });
});
