import { describe, expect, it } from 'bun:test';
import { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';

describe('ModelEntity', () => {
  it('can be instantiated', () => {
    const entity = new ModelEntity();
    expect(entity).toBeInstanceOf(ModelEntity);
  });

  it('accepts inputModalities as string array', () => {
    const entity = new ModelEntity();
    entity.inputModalities = ['text', 'image'];
    expect(entity.inputModalities).toEqual(['text', 'image']);
  });

  it('accepts outputModalities as string array', () => {
    const entity = new ModelEntity();
    entity.outputModalities = ['text'];
    expect(entity.outputModalities).toEqual(['text']);
  });

  it('accepts openRouterId as string', () => {
    const entity = new ModelEntity();
    entity.openRouterId = 'openai/gpt-4o';
    expect(entity.openRouterId).toBe('openai/gpt-4o');
  });

  it('has nullable modality fields by default', () => {
    const entity = new ModelEntity();
    expect(entity.inputModalities).toBeUndefined();
    expect(entity.outputModalities).toBeUndefined();
    expect(entity.openRouterId).toBeUndefined();
  });
});
