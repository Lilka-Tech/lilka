import { describe, expect, it } from 'bun:test';
import { MakeExecutionSchema } from '@/server/modules/execution/inbound/dtos/execution.dtos';

describe('Execution DTOs', () => {
  it('validates raw execution without agencyId', () => {
    const result = MakeExecutionSchema.safeParse({
      type: 'raw',
      input: 'test',
      output: 'result',
    });
    expect(result.success).toBe(true);
  });

  it('validates agency execution with agencyId', () => {
    const result = MakeExecutionSchema.safeParse({
      type: 'agency',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      input: 'run',
    });
    expect(result.success).toBe(true);
  });

  it('rejects agency execution without agencyId', () => {
    const result = MakeExecutionSchema.safeParse({
      type: 'agency',
      input: 'run',
    });
    expect(result.success).toBe(false);
  });
});
