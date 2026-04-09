import { describe, expect, it } from 'bun:test';
import { StepEntity } from '@/server/modules/lilka/steps/domain/entities/step.entity';

describe('StepEntity', () => {
  it('can be instantiated', () => {
    const entity = new StepEntity();
    expect(entity).toBeInstanceOf(StepEntity);
  });
});
