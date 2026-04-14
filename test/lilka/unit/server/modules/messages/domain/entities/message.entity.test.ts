import { describe, expect, it } from 'bun:test';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';

describe('MessageEntity', () => {
  it('can be instantiated', () => {
    const entity = new MessageEntity();
    expect(entity).toBeInstanceOf(MessageEntity);
  });
});
