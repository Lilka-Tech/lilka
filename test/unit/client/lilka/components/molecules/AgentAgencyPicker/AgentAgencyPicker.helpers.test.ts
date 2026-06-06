import { describe, expect, it } from 'bun:test';
import {
  displayChatAgentName,
  findDefaultChatAgent,
  isBuiltInChatAgent,
} from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';

describe('AgentAgencyPicker helpers', () => {
  it('recognizes Assistente Geral as the default chat agent', () => {
    const agents = [
      { id: 'custom', name: 'Custom' },
      { id: 'default', name: 'Assistente Geral' },
      { id: 'legacy', name: 'Lilka' },
    ];

    expect(findDefaultChatAgent(agents)?.id).toBe('default');
    expect(isBuiltInChatAgent({ name: 'Assistente Geral' })).toBe(true);
    expect(displayChatAgentName('Assistente Geral')).toBe('Assistente Geral');
  });
});
