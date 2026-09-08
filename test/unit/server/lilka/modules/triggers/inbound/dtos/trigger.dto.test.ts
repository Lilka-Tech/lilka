import { describe, expect, it } from 'bun:test';
import { CreateTriggerSchema, UpdateTriggerSchema } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';

describe('Trigger DTOs', () => {
  it('rejects explicit blank names in create and update while normalizing valid names', () => {
    const projectId = '550e8400-e29b-41d4-a716-446655440001';
    for (const name of ['', ' ', '\t\n', null]) {
      expect(CreateTriggerSchema.safeParse({ projectId, type: 'cron', cronExpression: '0 0 1 1 *', name }).success).toBe(false);
      expect(UpdateTriggerSchema.safeParse({ projectId, id: projectId, name }).success).toBe(false);
    }
    expect(UpdateTriggerSchema.parse({ projectId, id: projectId, name: ' Trimmed ' }).name).toBe('Trimmed');
  });

  it('validates CreateTriggerSchema with file-watch type', () => {
    const result = CreateTriggerSchema.safeParse({
      projectId: '550e8400-e29b-41d4-a716-446655440001',
      type: 'file-watch' as any,
      folderPath: '/watch/dir',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates CreateTriggerSchema with cron type', () => {
    const result = CreateTriggerSchema.safeParse({
      projectId: '550e8400-e29b-41d4-a716-446655440001',
      type: 'cron' as any,
      cronExpression: '0 * * * *',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates an agent-response-complete event trigger', () => {
    const result = CreateTriggerSchema.safeParse({
      projectId: '550e8400-e29b-41d4-a716-446655440001',
      type: 'agent-response-complete',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('validates UpdateTriggerSchema', () => {
    const result = UpdateTriggerSchema.safeParse({
      projectId: '550e8400-e29b-41d4-a716-446655440001',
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
