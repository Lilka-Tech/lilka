import { describe, expect, it } from 'bun:test';
import { MemoryManagerConfigAdapter } from '@/server/lilka/memories/outbound/adapters/memory-manager-config.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

const model = (name: string) => ({ name, provider: { name: 'test', apiKey: '', baseUrl: '', authFields: [] } });

describe('MemoryManagerConfigAdapter', () => {
  it('uses only the named system Memory Manager and its configured fallbacks', async () => {
    const adapter = new MemoryManagerConfigAdapter({
      findAllAgents: async () => [
        { id: 'other', name: 'Other system', type: AgentType.SYSTEM, systemPrompt: 'Wrong prompt', model: model('wrong') },
        {
          id: 'memory',
          name: 'Memory Manager',
          type: AgentType.SYSTEM,
          systemPrompt: 'Canonical policy',
          model: model('memory-primary'),
          fallbackModels: [model('memory-fallback')],
          temperature: 0.2,
        },
      ],
    } as any);

    const config = await adapter.query();

    expect(config).toMatchObject({
      agentId: 'memory',
      systemPrompt: 'Canonical policy',
      model: { name: 'memory-primary' },
      fallbackModels: [{ name: 'memory-fallback' }],
      temperature: 0.2,
    });
  });

  it('returns null instead of borrowing another agent when Memory Manager is missing or unconfigured', async () => {
    const withoutManager = new MemoryManagerConfigAdapter({
      findAllAgents: async () => [{ id: 'other', name: 'Other system', type: AgentType.SYSTEM, systemPrompt: 'Wrong', model: model('wrong') }],
    } as any);
    const withoutModel = new MemoryManagerConfigAdapter({
      findAllAgents: async () => [{ id: 'memory', name: 'Memory Manager', type: AgentType.SYSTEM, systemPrompt: 'Canonical', model: null }],
    } as any);

    expect(await withoutManager.query()).toBeNull();
    expect(await withoutModel.query()).toBeNull();
  });
});
