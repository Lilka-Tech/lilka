import { describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { DeleteSkillResponseSchema, toSkillListResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import { SkillRouter } from '@/server/lilka/skills/inbound/routers/skill.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillRouter', () => {
  const createRouter = (overrides: { querySkillsUseCase?: any; deleteSkillUseCase?: any; executeSkillCatalogScriptUseCase?: any } = {}) =>
    new SkillRouter(
      createPinoLoggerMock() as any,
      overrides.querySkillsUseCase ?? ({ execute: async () => [[], null] } as any), // querySkillsUseCase
      { execute: async () => null } as any, // querySkillByIdUseCase
      { execute: async () => null } as any, // createSkillUseCase
      { execute: async () => null } as any, // cloneSkillToProjectUseCase
      { execute: async () => null } as any, // updateSkillUseCase
      overrides.deleteSkillUseCase ?? ({ execute: async () => ({ affected: 1 }) } as any), // deleteSkillUseCase
      { execute: async () => {} } as any, // deleteSkillWithFileUseCase
      { execute: async () => [] } as any, // findOnlineSkillsUseCase
      { execute: async () => {} } as any, // installSkillUseCase
      { execute: async () => [] } as any, // searchSkillCatalogUseCase
      { execute: async () => ({}) } as any, // readSkillCatalogFileUseCase
      { execute: async () => ({ success: true, skillId: '1' }) } as any, // installCatalogSkillUseCase
      overrides.executeSkillCatalogScriptUseCase ?? ({ execute: async () => ({ stdout: '', stderr: '' }) } as any), // executeSkillCatalogScriptUseCase
      { importFiles: async () => ({ skillId: '1' }) } as any, // remoteSkillImportService
      { execute: async () => [] } as any, // querySkillFilesUseCase
      { execute: async () => [] } as any, // querySkillUsagesUseCase
      { execute: async () => ({}) } as any, // createSkillFileUseCase
      { execute: async () => ({}) } as any, // updateSkillFileUseCase
      { execute: async () => {} } as any, // deleteSkillFileUseCase
      {
        getRepository: () => ({
          findOneBy: async () => ({ id: '019b96d2-8488-7c5f-9a91-7e39bb11d950', installationOrigin: 'local', originProjectId: 'project-a' }),
        }),
      } as any,
    );

  it('delegates querySkills to use-case', async () => {
    const skills = [
      {
        id: '1',
        name: 'Test',
        description: 'desc',
      },
    ] as any[];

    const router = createRouter({
      querySkillsUseCase: { execute: async () => [skills, null] },
    });

    const result = await router.querySkills();
    expect(result).toEqual(toSkillListResponse(skills));
  });

  it('returns deleteSkill output compatible with the delete response schema', async () => {
    const router = createRouter({
      deleteSkillUseCase: { execute: async () => ({ affected: 1, raw: [] }) },
    });

    const result = await router.deleteSkill({ id: '019b96d2-8488-7c5f-9a91-7e39bb11d950' });

    expect(result).toEqual({ success: true, affected: 1, detachedBindings: 0 });
    expect(DeleteSkillResponseSchema.parse(result)).toEqual(result);
  });
  it('maps missing catalog scripts to NOT_FOUND while preserving unexpected failures', async () => {
    const missing = createRouter({
      executeSkillCatalogScriptUseCase: {
        execute: async () => {
          throw new NotFoundException('Skill not found');
        },
      },
    });
    await expect(missing.executeSkillCatalogScript({ ref: 'missing', scriptName: 'run', args: {} })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const unexpected = new Error('Unexpected disk failure');
    const failing = createRouter({
      executeSkillCatalogScriptUseCase: {
        execute: async () => {
          throw unexpected;
        },
      },
    });
    await expect(failing.executeSkillCatalogScript({ ref: 'missing', scriptName: 'run', args: {} })).rejects.toBe(unexpected);
  });
});
