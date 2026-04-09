import { describe, expect, it } from 'bun:test';
import type {
  AppStreamReasoningDelta,
  AppStreamTextDelta,
} from '@/server/modules/lilka/messages/domain/types/stream-events';
import { getStreamText } from '@/server/modules/lilka/messages/domain/types/stream-events';

describe('getStreamText', () => {
  it('extracts text from textDelta field (highest priority)', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', textDelta: 'hello' };
    expect(getStreamText(chunk)).toBe('hello');
  });

  it('extracts text from delta field when textDelta is absent', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', delta: 'world' };
    expect(getStreamText(chunk)).toBe('world');
  });

  it('extracts text from text field as last fallback', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', text: 'fallback' };
    expect(getStreamText(chunk)).toBe('fallback');
  });

  it('prefers textDelta over delta and text', () => {
    const chunk: AppStreamTextDelta = {
      type: 'text-delta',
      textDelta: 'first',
      delta: 'second',
      text: 'third',
    };
    expect(getStreamText(chunk)).toBe('first');
  });

  it('prefers delta over text when textDelta is undefined', () => {
    const chunk: AppStreamTextDelta = {
      type: 'text-delta',
      delta: 'second',
      text: 'third',
    };
    expect(getStreamText(chunk)).toBe('second');
  });

  it('returns empty string when all fields are undefined', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta' };
    expect(getStreamText(chunk)).toBe('');
  });

  it('works with reasoning-delta chunks', () => {
    const chunk: AppStreamReasoningDelta = {
      type: 'reasoning-delta',
      textDelta: 'thinking...',
    };
    expect(getStreamText(chunk)).toBe('thinking...');
  });

  it('handles reasoning-delta with text field', () => {
    const chunk: AppStreamReasoningDelta = {
      type: 'reasoning-delta',
      text: 'reasoning text',
    };
    expect(getStreamText(chunk)).toBe('reasoning text');
  });

  it('handles empty string values (empty string is falsy but valid for ??)', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', textDelta: '' };
    // nullish coalescing: '' is not nullish, so it should return ''
    expect(getStreamText(chunk)).toBe('');
  });
});
