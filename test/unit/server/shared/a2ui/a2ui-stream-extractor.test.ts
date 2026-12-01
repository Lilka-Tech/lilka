import { describe, expect, test } from 'bun:test';
import { A2uiStreamExtractor } from '@/server/shared/a2ui/a2ui-stream-extractor';

describe('A2uiStreamExtractor', () => {
  test('splits markdown from fenced JSONL messages', () => {
    const extractor = new A2uiStreamExtractor();
    const events = [
      ...extractor.push('Hello\n\n```a2ui-jsonl\n'),
      ...extractor.push('{"version":"v0.9","createSurface":{"surfaceId":"s1","catalogId":"basic"}}\n'),
      ...extractor.push('```\nTail'),
    ];
    expect(
      events
        .filter((e) => e.kind === 'markdown')
        .map((e) => (e.kind === 'markdown' ? e.text : ''))
        .join(''),
    ).toContain('Hello');
    expect(events.some((e) => e.kind === 'message')).toBe(true);
    expect(events.filter((e) => e.kind === 'markdown').some((e) => e.kind === 'markdown' && e.text.includes('Tail'))).toBe(true);
  });
});
