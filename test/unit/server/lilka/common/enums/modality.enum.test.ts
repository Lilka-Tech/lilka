import { describe, expect, it } from 'bun:test';
import { Modality } from '@/server/shared/domain/enums/modality.enum';

describe('Modality', () => {
  it('has text value', () => expect(Modality.TEXT).toBe('text' as Modality));
  it('has image value', () => expect(Modality.IMAGE).toBe('image' as Modality));
  it('has audio value', () => expect(Modality.AUDIO).toBe('audio' as Modality));
  it('has video value', () => expect(Modality.VIDEO).toBe('video' as Modality));
});
