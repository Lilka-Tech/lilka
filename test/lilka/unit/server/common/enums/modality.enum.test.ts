import { describe, expect, it } from 'bun:test';
import { Modality } from '@/server/shared/common/enums/modality.enum';

describe('Modality', () => {
  it('has text value', () => expect(Modality.TEXT).toBe('text'));
  it('has image value', () => expect(Modality.IMAGE).toBe('image'));
  it('has audio value', () => expect(Modality.AUDIO).toBe('audio'));
  it('has video value', () => expect(Modality.VIDEO).toBe('video'));
});
