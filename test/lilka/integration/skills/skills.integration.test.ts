import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import { SkillService } from '@/server/modules/lilka/skills/domain/services/skill.service';

let app: any;
let service: SkillService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.skills]));
  service = app.get(SkillService);
});

afterAll(async () => {
  await app.close();
});

describe('SkillService integration', () => {
  let skillId: string;

  it('creates a skill', async () => {
    const skill = await service.create({
      name: 'TestSkill',
      description: 'A test skill',
    });
    if (!skill) {
      throw new Error('Expected skill to be created');
    }
    expect(skill.id).toBeDefined();
    expect(skill.name).toBe('TestSkill');
    skillId = skill.id;
  });

  it('finds all skills', async () => {
    const all = await service.findAll();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('finds by id', async () => {
    const found = await service.findById(skillId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('TestSkill');
  });

  it('finds by name', async () => {
    const found = await service.findByName('TestSkill');
    expect(found).not.toBeNull();
    expect(found!.id).toBe(skillId);
  });

  it('updates a skill', async () => {
    const updated = await service.update({ id: skillId, description: 'Updated desc' });
    expect(updated).not.toBeNull();
    expect(updated!.description).toBe('Updated desc');
  });

  it('deletes a skill', async () => {
    await service.delete(skillId);
    const found = await service.findById(skillId);
    expect(found).toBeNull();
  });
});
