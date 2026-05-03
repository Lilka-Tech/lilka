import { describe, expect, it } from 'bun:test';
import { SkillFormatter } from '@/server/lilka/skills/inbound/formatters/skill.formatter';
import { SkillRouter } from '@/server/lilka/skills/inbound/routers/skill.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillRouter', () => {
  it('delegates querySkills to use-case', async () => {
    const skills = [
      {
        id: '1',
        name: 'Test',
        description: 'desc',
      },
    ] as any[];

    const formatter = new SkillFormatter();
    const router = new SkillRouter(
      createPinoLoggerMock() as any,
      { execute: async () => [skills, null] } as any, // querySkillsUseCase
      { execute: async () => null } as any, // querySkillByIdUseCase
      { execute: async () => null } as any, // createSkillUseCase
      { execute: async () => null } as any, // updateSkillUseCase
      { execute: async () => ({ affected: 1 }) } as any, // deleteSkillUseCase
      { execute: async () => {} } as any, // deleteSkillWithFileUseCase
      { execute: async () => [] } as any, // findOnlineSkillsUseCase
      { execute: async () => {} } as any, // installSkillUseCase
      { execute: async () => [] } as any, // searchSkillCatalogUseCase
      { execute: async () => ({}) } as any, // readSkillCatalogFileUseCase
      { execute: async () => ({ success: true, skillId: '1' }) } as any, // installCatalogSkillUseCase
      { execute: async () => ({ stdout: '', stderr: '' }) } as any, // executeSkillCatalogScriptUseCase
      { execute: async () => [] } as any, // querySkillFilesUseCase
      { execute: async () => ({}) } as any, // createSkillFileUseCase
      { execute: async () => ({}) } as any, // updateSkillFileUseCase
      { execute: async () => {} } as any, // deleteSkillFileUseCase
      formatter,
    );

    const result = await router.querySkills();
    expect(result).toEqual(formatter.toSkillListResponse(skills));
  });
});
