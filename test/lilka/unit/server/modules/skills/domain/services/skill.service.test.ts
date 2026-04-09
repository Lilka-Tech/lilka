import { describe, expect, it } from 'bun:test';
import { SkillService } from '@/server/modules/lilka/skills/domain/services/skill.service';

describe('SkillService', () => {
  it('delegates findAll to repository', async () => {
    const skills = [{ id: '1', name: 'Test' }] as any[];

    const service = new SkillService(
      { findAll: async () => skills } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { emit: () => {} } as any,
    );

    const result = await service.findAll();
    expect(result).toEqual(skills);
  });

  it('delegates findByName to repository', async () => {
    const skill = { id: '1', name: 'Test' } as any;

    const service = new SkillService(
      { findByName: async () => skill } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { emit: () => {} } as any,
    );

    const result = await service.findByName('Test');
    expect(result).toEqual(skill);
  });
});
