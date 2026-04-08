import { describe, expect, it } from 'bun:test';
import { SkillRouter } from '@/server/modules/lilka/skills/inbound/routers/skill.router';

describe('SkillRouter', () => {
  it('delegates querySkills to service', async () => {
    const skills = [{ id: '1', name: 'Test' }] as any[];

    const router = new SkillRouter({
      findAll: async () => skills,
    } as any);

    const result = await router.querySkills();
    expect(result).toEqual(skills);
  });
});
