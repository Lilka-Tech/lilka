import { describe, expect, it } from 'bun:test';
import { AgentToolPermissionEntity } from '@/server/modules/lilka/agents/domain/entities/agent-tool-permission.entity';

describe('AgentToolPermissionEntity', () => {
  it('can be instantiated', () => {
    const entity = new AgentToolPermissionEntity();
    expect(entity).toBeInstanceOf(AgentToolPermissionEntity);
  });
});
