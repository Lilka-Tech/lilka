import { describe, expect, it } from 'bun:test';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent/MessageContent';

describe('messageContentToText', () => {
  it('returns plain string content unchanged', () => {
    expect(messageContentToText('hello')).toBe('hello');
  });

  it('joins text parts and derives a name for persisted file parts without a name', () => {
    const text = messageContentToText([
      { type: 'text', text: 'veja' },
      { type: 'file', mediaType: 'text/plain', url: 'file:///src/foo.ts', delivery: 'text' },
    ]);
    expect(text).toContain('veja');
    expect(text).toContain('[arquivo: foo.ts]');
  });
});
