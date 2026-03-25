import { describe, expect, it } from 'bun:test';
import { SkillsRegistry } from '@/server/modules/skills/outbound/adapters/skill.registry';

describe('SkillsRegistry', () => {
  it('creates an instance', () => {
    const registry = new SkillsRegistry({} as any);
    expect(registry).toBeDefined();
  });
});
