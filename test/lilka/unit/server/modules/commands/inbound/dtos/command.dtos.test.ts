import { describe, expect, it } from 'bun:test';
import {
  CreateCommandSchema,
  ExecuteCommandSchema,
} from '@/server/modules/lilka/commands/inbound/dtos/command.dtos';

describe('Command DTOs', () => {
  it('validates CreateCommandSchema', () => {
    const result = CreateCommandSchema.safeParse({
      name: 'Test',
      description: 'desc',
      agentId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates ExecuteCommandSchema', () => {
    const result = ExecuteCommandSchema.safeParse({
      commandId: '550e8400-e29b-41d4-a716-446655440000',
      input: 'do something',
    });
    expect(result.success).toBe(true);
  });
});
