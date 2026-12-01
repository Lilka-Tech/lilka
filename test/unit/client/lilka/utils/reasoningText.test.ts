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

import { createInlineReasoningParser } from '@/client/lilka/utils/reasoningText';
import { createStreamUiState, reduceStreamTextDelta } from '@/client/lilka/utils/stream-event-state';

const incrementalCases = [
  'plain 🙂 text',
  '<think>secret</think>\nhello',
  'before<think>secret</think>after',
  'visible<think>unfinished',
  'private</think> \nOK',
  '<THINK mode="x">secret</THINK>\tOK',
  '<thing>literal</thing>',
  '<thinker>literal</thinker>',
  'x < y > z',
  '<think attr="long value">secret</think>A<think>two</think>B',
  '<think>nested<think>secret</think>done',
  '<<think>hidden</think>visible',
  '&lt;think>literal',
  '<think/><think>nested</think>done',
];
it('incremental reasoning matches stateless oracle and visible parts at every prefix and split', () => {
  for (const text of incrementalCases)
    for (let split = 0; split <= text.length; split++) {
      const parser = createInlineReasoningParser();
      const state = createStreamUiState();
      let raw = '';
      for (const chunk of [text.slice(0, split), text.slice(split)]) {
        raw += chunk;
        const update = parser.append(chunk);
        reduceStreamTextDelta(state, chunk);
        const expected = stripInlineReasoningTags(raw);
        expect(update.text).toBe(expected);
        expect(state.text).toBe(expected);
        expect(
          state.parts
            .filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join(''),
        ).toBe(expected);
      }
    }
});
it('visits each character once even after a closed think block and keeps literal HTML', () => {
  const parser = createInlineReasoningParser();
  const prefix = '<think>fixture</think>';
  parser.append(prefix);
  for (let i = 0; i < 20000; i++) parser.append('0123456789abcdef');
  expect(parser.scannedCharacters).toBe(prefix.length + 320000);
  expect(parser.append('<b>literal</b>').text).toEndWith('<b>literal</b>');
});
it('single-character chunks preserve each oracle prefix, including opening attributes and literal tags', () => {
  for (const text of incrementalCases) {
    const parser = createInlineReasoningParser();
    let raw = '';
    for (const char of text) {
      raw += char;
      expect(parser.append(char).text).toBe(stripInlineReasoningTags(raw));
    }
  }
});
it('retracts a split inline tag across a tool boundary without removing the tool', () => {
  const state = createStreamUiState();
  reduceStreamTextDelta(state, 'before<th');
  state.parts.push({ type: 'tool-call', toolCall: { id: 'fixture-tool', name: 'fixture', input: '{}' } });
  state.currentTextPart = null;
  reduceStreamTextDelta(state, 'ink>hidden</think>after');
  expect(state.text).toBe('beforeafter');
  expect(
    state.parts
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join(''),
  ).toBe('beforeafter');
  expect(state.parts.filter((part) => part.type === 'tool-call')).toHaveLength(1);
});
it('preserves repeated stray closings and ambiguous malformed markup like the legacy oracle', () => {
  for (const text of ['</THINK></think>', '<think x </think>hello', '<thi<think>x</think>nk>', '<<think>x</think>think>']) {
    const parser = createInlineReasoningParser();
    let raw = '';
    for (const char of text) {
      raw += char;
      expect(parser.append(char).text).toBe(stripInlineReasoningTags(raw));
    }
  }
});
it('literal shifts and HTML do not trigger accumulated rescans', () => {
  const parser = createInlineReasoningParser();
  const chunk = 'n << 2 <b>literal</b>';
  for (let i = 0; i < 1000; i++) parser.append(chunk);
  expect(parser.scannedCharacters).toBe(chunk.length * 1000);
});
