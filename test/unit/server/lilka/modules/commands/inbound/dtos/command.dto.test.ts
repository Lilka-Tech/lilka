import { describe, expect, it } from 'bun:test';
import { CreateCommandSchema } from '@/server/lilka/commands/domain/dtos/command.dto';

describe('Command DTOs', () => {
  it('validates CreateCommandSchema', () => {
    const result = CreateCommandSchema.safeParse({
      name: 'Test',
      description: 'desc',
      agentId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });
});
