import { describe, expect, it } from 'bun:test';
import { SkillsRegistry } from '@/server/lilka/skills/outbound/adapters/skill.registry';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillsRegistry', () => {
  it('creates an instance', () => {
    const registry = new SkillsRegistry(
      createPinoLoggerMock() as any,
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
