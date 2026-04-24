import { describe, expect, it } from 'bun:test';
import { stripInlineReasoningTags } from '@/client/lilka/utils/reasoningText';

describe('stripInlineReasoningTags', () => {
  it('removes complete think blocks', () => {
    expect(stripInlineReasoningTags('<think>private reasoning</think>\nOK')).toBe('OK');
  });

  it('removes text before a stray closing think tag', () => {
    expect(stripInlineReasoningTags('private reasoning</think>\nOK')).toBe('OK');
  });

  it('hides an unfinished think block while streaming', () => {
    expect(stripInlineReasoningTags('visible\n<think>private reasoning')).toBe('visible\n');
  });
});
