import { describe, expect, it } from 'bun:test';
import { CreateStepSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';

describe('Step DTOs', () => {
  it('validates CreateStepSchema', () => {
    const result = CreateStepSchema.safeParse({
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Step 1',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty name', () => {
    const result = CreateStepSchema.safeParse({
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      name: '',
    });
    expect(result.success).toBe(false);
  });
});
