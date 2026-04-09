import { describe, expect, it } from 'bun:test';
import { ChatInput } from '@/client/lilka/components/molecules/ChatInput/ChatInput';

describe('ChatInput', () => {
  it('exports ChatInput component', () => {
    expect(ChatInput).toBeDefined();
    expect(typeof ChatInput).toBe('function');
  });
});
