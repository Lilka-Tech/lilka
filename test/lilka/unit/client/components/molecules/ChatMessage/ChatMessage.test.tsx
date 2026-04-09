import { describe, expect, it } from 'bun:test';
import { ChatMessage } from '@/client/lilka/components/molecules/ChatMessage/ChatMessage';

describe('ChatMessage', () => {
  it('exports ChatMessage component', () => {
    expect(ChatMessage).toBeDefined();
    expect(typeof ChatMessage).toBe('function');
  });
});
