import { describe, expect, it } from 'bun:test';
import {
  CreateTriggerSchema,
  UpdateTriggerSchema,
} from '@/server/modules/lilka/triggers/inbound/dtos/trigger.dtos';

describe('Trigger DTOs', () => {
  it('validates CreateTriggerSchema', () => {
    const result = CreateTriggerSchema.safeParse({
      folderPath: '/watch/dir',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates UpdateTriggerSchema', () => {
    const result = UpdateTriggerSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      isActive: false,
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty folderPath in CreateTriggerSchema', () => {
    const result = CreateTriggerSchema.safeParse({
      folderPath: '',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(false);
  });
});
