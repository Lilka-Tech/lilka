import { describe, expect, it } from 'bun:test';
import { SkillPackageMapper } from '@/server/lilka/packages/outbound/mappers/skill-package.mapper';

const mapper = new SkillPackageMapper();

describe('SkillPackageMapper', () => {
  it('maps SkillEntity to PackageSkill', () => {
    const entity = {
      id: 'skill-1',
      name: 'My Skill',
      description: 'A great skill',
      promptTemplate: '',
      groupId: 'group-1',
      group: { id: 'group-1', name: 'Automation', description: null, icon: null },
      files: [
        { id: 'file-1', path: 'SKILL.md', content: '# My Skill', skill: {} },
        { id: 'file-2', path: 'manifest.json', content: '{}', skill: {} },
        { id: 'file-3', path: '.DS_Store', content: 'metadata', skill: {} },
      ],
    } as any;

    const result = mapper.toPackageSkill(entity);

    expect(result.name).toBe('My Skill');
    expect(result.description).toBe('A great skill');
    expect(result.groupName).toBe('Automation');
    expect(result.files).toHaveLength(2);
    expect(result.files.map((file) => file.path)).not.toContain('.DS_Store');
    expect(result.files[0].path).toBe('SKILL.md');
    expect(result.files[0].content).toBe('# My Skill');
    expect(result).not.toHaveProperty('id');
    expect(result).not.toHaveProperty('promptTemplate');
    expect(result).not.toHaveProperty('groupId');
  });

  it('maps null group to null groupName', () => {
    const entity = {
      id: 'skill-2',
      name: 'Ungrouped',
      description: 'No group',
      promptTemplate: '',
      group: null,
      files: [],
    } as any;

    const result = mapper.toPackageSkill(entity);
    expect(result.groupName).toBeNull();
  });
});
