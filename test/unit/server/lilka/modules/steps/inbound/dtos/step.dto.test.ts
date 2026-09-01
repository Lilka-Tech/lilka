import { describe, expect, it } from 'bun:test';
import { CreateStepSchema, StepResponseSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';

const stepResponse = {
  id: '550e8400-e29b-41d4-a716-446655440001',
  agencyId: '550e8400-e29b-41d4-a716-446655440000',
  name: 'Step 1',
  description: null,
  numberOfReexecutions: null,
  agentId: null,
  subAgencyId: null,
  parentId: null,
  allowedNextStepIds: [],
  maxRetries: 3,
};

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

  it('rejects the removed order field', () => {
    expect(
      CreateStepSchema.safeParse({ agencyId: '550e8400-e29b-41d4-a716-446655440000', name: 'Step 1', order: 0 }).success,
    ).toBe(false);
  });

  it('validates explicit StepResponseSchema payloads with recursive parallel children', () => {
    const result = StepResponseSchema.safeParse({
      ...stepResponse,
      parallelChildren: [
        {
          ...stepResponse,
          id: '550e8400-e29b-41d4-a716-446655440002',
          name: 'Parallel child',
          parentId: '550e8400-e29b-41d4-a716-446655440001',
          parallelChildren: [],
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('rejects unknown StepResponseSchema fields', () => {
    const result = StepResponseSchema.safeParse({
      ...stepResponse,
      agency: { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Agency' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects invalid recursive step children', () => {
    const result = StepResponseSchema.safeParse({
      ...stepResponse,
      parallelChildren: [{ id: '550e8400-e29b-41d4-a716-446655440002' }],
    });

    expect(result.success).toBe(false);
  });
});
