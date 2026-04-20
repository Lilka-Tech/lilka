import { describe, expect, it } from 'bun:test';
import { MessagesDto } from '@/server/lilka/messages/domain/dtos/messages.dto';

describe('Messages DTOs', () => {
  it('validates StreamInput with valid payload', () => {
    const result = MessagesDto.StreamInput.safeParse({
      taskId: '550e8400-e29b-41d4-a716-446655440000',
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: 'hello',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty userPrompt', () => {
    const result = MessagesDto.StreamInput.safeParse({
      taskId: '550e8400-e29b-41d4-a716-446655440000',
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: '',
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-uuid taskId', () => {
    const result = MessagesDto.StreamInput.safeParse({
      taskId: 'not-a-uuid',
      agentId: '550e8400-e29b-41d4-a716-446655440001',
      userPrompt: 'hi',
    });
    expect(result.success).toBe(false);
  });
});
