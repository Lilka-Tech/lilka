import { describe, expect, it } from 'bun:test';
import { SkillFormatter } from '@/server/lilka/skills/inbound/formatters/skill.formatter';
import { SkillRouter } from '@/server/lilka/skills/inbound/routers/skill.router';

describe('SkillRouter', () => {
  it('delegates querySkills to service', async () => {
    const skills = [
      {
        id: '1',
        name: 'Test',
        description: 'desc',
      },
    ] as any[];

    const formatter = new SkillFormatter();
    const router = new SkillRouter(
      {
        findAll: async () => skills,
      } as any,
      formatter,
    );

    const result = await router.querySkills();
    expect(result).toEqual(formatter.toDtoList(skills));
  });
});
