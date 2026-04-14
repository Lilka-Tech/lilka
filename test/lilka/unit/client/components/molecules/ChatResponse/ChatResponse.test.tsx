import { describe, expect, it } from 'bun:test';
import { ChatResponse } from '@/client/lilka/features/cowork/components/molecules/ChatResponse/ChatResponse';

describe('ChatResponse', () => {
  it('exports ChatResponse component', () => {
    expect(ChatResponse).toBeDefined();
    expect(typeof ChatResponse).toBe('function');
  });
});
