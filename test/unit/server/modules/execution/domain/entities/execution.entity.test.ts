import { describe, expect, it } from 'bun:test';
import { ExecutionEntity } from '@/server/modules/execution/domain/entities/execution.entity';

describe('ExecutionEntity', () => {
  it('can be instantiated', () => {
    const entity = new ExecutionEntity();
    expect(entity).toBeInstanceOf(ExecutionEntity);
  });
});
