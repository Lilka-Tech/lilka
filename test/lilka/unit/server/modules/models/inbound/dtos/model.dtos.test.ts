import { describe, expect, it } from 'bun:test';
import { CreateModelSchema } from '@/server/modules/lilka/models/inbound/dtos/model.dtos';

describe('Model DTOs', () => {
  it('validates CreateModelSchema', () => {
    const result = CreateModelSchema.safeParse({
      providerId: '550e8400-e29b-41d4-a716-446655440000',
      name: 'gpt-4',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty model name', () => {
    const result = CreateModelSchema.safeParse({
      providerId: '550e8400-e29b-41d4-a716-446655440000',
      name: '',
    });
    expect(result.success).toBe(false);
  });
});
