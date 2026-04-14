import { describe, expect, it } from 'bun:test';
import { StreamTextHelper } from '@/server/lilka/messages/domain/helpers/stream-text.helper';
import type {
  AppStreamReasoningDelta,
  AppStreamTextDelta,
} from '@/server/lilka/messages/domain/types/stream-events';

describe('getStreamText', () => {
  it('extracts text from textDelta field (highest priority)', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', textDelta: 'hello' };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('hello');
  });

  it('extracts text from delta field when textDelta is absent', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', delta: 'world' };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('world');
  });

  it('extracts text from text field as last fallback', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', text: 'fallback' };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('fallback');
  });

  it('prefers textDelta over delta and text', () => {
    const chunk: AppStreamTextDelta = {
      type: 'text-delta',
      textDelta: 'first',
      delta: 'second',
      text: 'third',
    };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('first');
  });

  it('prefers delta over text when textDelta is undefined', () => {
    const chunk: AppStreamTextDelta = {
      type: 'text-delta',
      delta: 'second',
      text: 'third',
    };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('second');
  });

  it('returns empty string when all fields are undefined', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta' };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('');
  });

  it('works with reasoning-delta chunks', () => {
    const chunk: AppStreamReasoningDelta = {
      type: 'reasoning-delta',
      textDelta: 'thinking...',
    };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('thinking...');
  });

  it('handles reasoning-delta with text field', () => {
    const chunk: AppStreamReasoningDelta = {
      type: 'reasoning-delta',
      text: 'reasoning text',
    };
    expect(StreamTextHelper.getStreamText(chunk)).toBe('reasoning text');
  });

  it('handles empty string values (empty string is falsy but valid for ??)', () => {
    const chunk: AppStreamTextDelta = { type: 'text-delta', textDelta: '' };
    // nullish coalescing: '' is not nullish, so it should return ''
    expect(StreamTextHelper.getStreamText(chunk)).toBe('');
  });
});
