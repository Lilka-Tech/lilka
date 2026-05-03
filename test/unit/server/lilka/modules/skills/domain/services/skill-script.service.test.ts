import { describe, expect, it } from 'bun:test';
import { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillScriptService helpers', () => {
  it('parses scripts from manifest content and falls back to empty array', () => {
    expect(SkillScriptService.parseManifestScripts('{"scripts":[{"name":"build","description":"","entrypoint":"scripts/build.sh","arguments":[]}]}')).toEqual([
      { name: 'build', description: '', entrypoint: 'scripts/build.sh', arguments: [] },
    ]);

    expect(SkillScriptService.parseManifestScripts('not-json')).toEqual([]);
  });

  it('rejects script entrypoints outside the skill directory', () => {
    expect(() => SkillScriptService.resolveSkillScriptPath('/tmp/skills/my-skill', '../hack.sh')).toThrow('Invalid script entrypoint: ../hack.sh');
  });
});

describe('SkillScriptService', () => {
  it('delegates manifest reading to the file repository', async () => {
    const service = new SkillScriptService(
      createPinoLoggerMock() as any,
      {} as any,
      {
        findBySkillId: async () => [{ path: 'manifest.json', content: '{"scripts":[]}' }],
      } as any,
      {} as any,
      {} as any,
    );

    expect(await service.getSkillScripts('skill-1')).toEqual([]);
  });

  it('rejects scripts not declared in manifest.json', async () => {
    const service = new SkillScriptService(
      createPinoLoggerMock() as any,
      { findById: async () => ({ id: 'skill-1', name: 'my-skill' }) } as any,
      {
        findBySkillId: async () => [
          {
            path: 'manifest.json',
            content: '{"scripts":[{"name":"allowed","description":"","entrypoint":"scripts/allowed.sh","arguments":[]}]}',
          },
        ],
      } as any,
      {} as any,
      {} as any,
    );

    await expect(service.executeScript('skill-1', 'scripts/allowed.sh', {})).rejects.toThrow('Script "scripts/allowed.sh" not found');
  });
});
