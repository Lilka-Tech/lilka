import { describe, expect, test } from 'bun:test';
import { CreateRecordingInput } from '@/server/lilka/recordings/inbound/dtos/recording.dto';

describe('CreateRecordingInput DTO', () => {
  const validInput = {
    projectId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    name: 'Test',
    durationMs: 1000,
    data: 'aGVsbG8=',
  };

  test('should accept valid input', () => {
    const result = CreateRecordingInput.safeParse(validInput);
    expect(result.success).toBe(true);
  });

  test('should reject name longer than 255 characters', () => {
    const result = CreateRecordingInput.safeParse({ ...validInput, name: 'x'.repeat(256) });
    expect(result.success).toBe(false);
  });

  test('should reject data larger than 67_108_864 characters', () => {
    const result = CreateRecordingInput.safeParse({ ...validInput, data: 'x'.repeat(67_108_865) });
    expect(result.success).toBe(false);
  });

  test('should reject non-positive durationMs', () => {
    const result = CreateRecordingInput.safeParse({ ...validInput, durationMs: 0 });
    expect(result.success).toBe(false);
  });

  test('should reject invalid projectId (not UUID)', () => {
    const result = CreateRecordingInput.safeParse({ ...validInput, projectId: 'not-a-uuid' });
    expect(result.success).toBe(false);
  });

  test('should accept optional sources', () => {
    const result = CreateRecordingInput.safeParse({
      ...validInput,
      sources: [{ type: 'display', label: 'Screen' }],
    });
    expect(result.success).toBe(true);
  });

  test('should reject invalid source type', () => {
    const result = CreateRecordingInput.safeParse({
      ...validInput,
      sources: [{ type: 'invalid', label: 'Screen' }],
    });
    expect(result.success).toBe(false);
  });
});
