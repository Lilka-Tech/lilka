import { describe, expect, it } from 'bun:test';
import {
  CreateAgentSchema,
  ExecuteAgentSchema,
} from '@/server/modules/lilka/agents/inbound/dtos/agent.dtos';

describe('Agent DTOs', () => {
  it('validates CreateAgentSchema with required fields', () => {
    const result = CreateAgentSchema.safeParse({
      name: 'Agent',
      description: 'An agent',
      systemPrompt: 'You are helpful',
    });
    expect(result.success).toBe(true);
  });

  it('rejects CreateAgentSchema with empty systemPrompt', () => {
    const result = CreateAgentSchema.safeParse({
      name: 'Agent',
      description: 'desc',
      systemPrompt: '',
    });
    expect(result.success).toBe(false);
  });

  it('validates ExecuteAgentSchema', () => {
    const result = ExecuteAgentSchema.safeParse({
      agentId: '550e8400-e29b-41d4-a716-446655440000',
      userPrompt: 'hello',
      conversationId: '550e8400-e29b-41d4-a716-446655440001',
    });
    expect(result.success).toBe(true);
  });
});
