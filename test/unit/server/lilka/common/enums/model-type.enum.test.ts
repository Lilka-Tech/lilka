import { describe, expect, it } from 'bun:test';
import { ModelType } from '@/server/shared/domain/enums/model-type.enum';

describe('ModelType', () => {
  it('has TEXT, IMAGE, and AUDIO values', () => {
    expect(String(ModelType.TEXT)).toBe('text');
    expect(String(ModelType.IMAGE)).toBe('image');
    expect(String(ModelType.AUDIO)).toBe('audio');
  });
});
