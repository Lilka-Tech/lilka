import { describe, expect, it } from 'bun:test';
import { ToolEntity } from '@/server/modules/tools/domain/entities/tool.entity';

describe('ToolEntity', () => {
  it('can be instantiated', () => {
    const entity = new ToolEntity();
    expect(entity).toBeInstanceOf(ToolEntity);
  });
});
