import { describe, expect, it } from 'bun:test';
import {
  decodeRecordingTtlValue,
  encodeRecordingTtlValue,
  recordingsTtlFromDays,
  recordingsTtlToDays,
} from '@/client/lilka/lib/recordingsTtl';

describe('recordingsTtl', () => {
  it('round-trips never', () => {
    const value = { kind: 'never' as const };
    expect(decodeRecordingTtlValue(encodeRecordingTtlValue(value))).toEqual(value);
    expect(recordingsTtlToDays(value)).toBeNull();
  });

  it('converts duration units to days', () => {
    expect(recordingsTtlToDays({ kind: 'duration', amount: 2, unit: 'weeks' })).toBe(14);
    expect(recordingsTtlToDays({ kind: 'duration', amount: 1, unit: 'months' })).toBe(30);
    expect(recordingsTtlToDays({ kind: 'duration', amount: 1, unit: 'years' })).toBe(365);
  });

  it('decodes exact day counts into the largest matching unit', () => {
    expect(recordingsTtlFromDays(365)).toEqual({ kind: 'duration', amount: 1, unit: 'years' });
    expect(recordingsTtlFromDays(30)).toEqual({ kind: 'duration', amount: 1, unit: 'months' });
    expect(recordingsTtlFromDays(14)).toEqual({ kind: 'duration', amount: 2, unit: 'weeks' });
    expect(recordingsTtlFromDays(5)).toEqual({ kind: 'duration', amount: 5, unit: 'days' });
  });

  it('falls back to the nearest supported option for legacy values', () => {
    expect(recordingsTtlFromDays(15)).toEqual({ kind: 'duration', amount: 2, unit: 'weeks' });
  });
});
