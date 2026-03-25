import { describe, expect, it } from 'bun:test';
import { ConversationEntity } from '@/server/modules/conversations/domain/entities/conversation.entity';

describe('ConversationEntity', () => {
  it('can be instantiated', () => {
    const entity = new ConversationEntity();
    expect(entity).toBeInstanceOf(ConversationEntity);
  });
});
