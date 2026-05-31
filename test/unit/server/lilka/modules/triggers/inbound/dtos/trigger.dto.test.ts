import { describe, expect, it } from 'bun:test';
import { CreateTriggerSchema, UpdateTriggerSchema } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';

describe('Trigger DTOs', () => {
  it('validates CreateTriggerSchema with file-watch type', () => {
    const result = CreateTriggerSchema.safeParse({
      type: 'file-watch' as any,
      folderPath: '/watch/dir',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates CreateTriggerSchema with cron type', () => {
    const result = CreateTriggerSchema.safeParse({
      type: 'cron' as any,
      cronExpression: '0 * * * *',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates CreateTriggerSchema with webhook type', () => {
    const result = CreateTriggerSchema.safeParse({
      type: 'webhook' as any,
      name: 'Order webhook',
      webhookSlug: 'order-created',
      webhookSecret: 'secret',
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
      type: 'file-watch' as any,
      folderPath: '',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(false);
  });

  it('rejects CreateTriggerSchema without type discriminator', () => {
    const result = CreateTriggerSchema.safeParse({
      folderPath: '/watch/dir',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(false);
  });
});
