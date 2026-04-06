import { describe, expect, it } from 'bun:test';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';

describe('AgentEntity', () => {
  it('can be instantiated', () => {
    const entity = new AgentEntity();
    expect(entity).toBeInstanceOf(AgentEntity);
  });
});
