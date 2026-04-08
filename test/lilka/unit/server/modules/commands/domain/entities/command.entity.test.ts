import { describe, expect, it } from 'bun:test';
import { CommandEntity } from '@/server/modules/lilka/commands/domain/entities/command.entity';

describe('CommandEntity', () => {
  it('can be instantiated', () => {
    const entity = new CommandEntity();
    expect(entity).toBeInstanceOf(CommandEntity);
  });
});
