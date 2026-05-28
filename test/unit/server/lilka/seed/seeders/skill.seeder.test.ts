import { beforeEach, describe, expect, it } from 'bun:test';
import { SKILL_FIXTURES } from '@/server/lilka/seed/fixtures/skills.fixture';
import { SkillSeeder } from '@/server/lilka/seed/seeders/skill.seeder';
import { SkillDto } from '@/server/lilka/skills/domain/types/skill.types';

type StoredSkill = { id: string; name: string; description: string };

class FakeQuerySkillByName {
  existing: StoredSkill[] = [];
  async execute(name: string): Promise<StoredSkill | null> {
    return this.existing.find((s) => s.name === name) ?? null;
  }
}

class FakeCreateSkill {
  created: Array<{ name: string; description: string }> = [];
  async execute(data: { name: string; description: string }): Promise<StoredSkill> {
    const skill: StoredSkill = {
      id: `skill-${this.created.length}`,
      name: data.name,
      description: data.description,
    };
    this.created.push(data);
    return skill;
  }
}

describe('SkillSeeder', () => {
  let query: FakeQuerySkillByName;
  let create: FakeCreateSkill;
  let seeder: SkillSeeder;

  beforeEach(() => {
    query = new FakeQuerySkillByName();
    create = new FakeCreateSkill();
    seeder = new SkillSeeder(query as any, create as any);
  });

  it('has scope "skills"', () => {
    expect(seeder.scope).toBe('skills');
  });

  it('creates all fixtures when skill table is empty', async () => {
    await seeder.run();
    expect(create.created).toHaveLength(SKILL_FIXTURES.length);
    const names = create.created.map((s) => s.name).sort();
    expect(names).toEqual([...SKILL_FIXTURES.map((s) => s.name)].sort());
  });

  it('is idempotent — skips existing skills by name', async () => {
    query.existing.push({ id: 'existing', name: SKILL_FIXTURES[0].name, description: 'old' });
    await seeder.run();
    expect(create.created).toHaveLength(SKILL_FIXTURES.length - 1);
    expect(create.created.find((s) => s.name === SKILL_FIXTURES[0].name)).toBeUndefined();
  });

  it('skips all when every fixture already exists', async () => {
    for (const f of SKILL_FIXTURES) {
      query.existing.push({ id: `existing-${f.name}`, name: f.name, description: 'old' });
    }
    await seeder.run();
    expect(create.created).toHaveLength(0);
  });

  it('every fixture passes SkillDto.CreateInput validation', () => {
    for (const fixture of SKILL_FIXTURES) {
      expect(() => SkillDto.CreateInput.parse(fixture)).not.toThrow();
    }
  });

  it('clear() is a safe no-op', async () => {
    await expect(seeder.clear()).resolves.toBeUndefined();
  });
});
