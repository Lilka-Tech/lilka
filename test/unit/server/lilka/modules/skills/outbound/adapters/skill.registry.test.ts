import { describe, expect, it } from 'bun:test';
import { SkillsRegistry } from '@/server/lilka/skills/outbound/adapters/skill.registry';

describe('SkillsRegistry', () => {
  it('creates an instance', () => {
    const registry = new SkillsRegistry(
      {} as any, // querySkillsUseCase
      {} as any, // querySkillByNameUseCase
      {} as any, // createSkillUseCase
      {} as any, // updateSkillUseCase
      {} as any, // createSkillFileUseCase
      {} as any, // skillFilesystemService
      {} as any, // skillFileSyncService
      {} as any, // frontmatterParser
      {} as any, // directoryScanner
    );
    expect(registry).toBeDefined();
  });
});
