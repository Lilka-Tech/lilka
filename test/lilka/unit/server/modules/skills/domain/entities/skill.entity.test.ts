import { describe, expect, it } from 'bun:test';
import { SkillEntity } from '@/server/modules/lilka/skills/domain/entities/skill.entity';

describe('SkillEntity', () => {
  it('can be instantiated', () => {
    const entity = new SkillEntity();
    expect(entity).toBeInstanceOf(SkillEntity);
  });
});
