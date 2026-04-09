import { describe, expect, it } from 'bun:test';
import {
  parseManifestScripts,
  resolveSkillScriptPath,
  SkillScriptService,
} from '@/server/modules/lilka/skills/domain/services/skill-script.service';

describe('SkillScriptService helpers', () => {
  it('parses scripts from manifest content and falls back to empty array', () => {
    expect(
      parseManifestScripts(
        '{"scripts":[{"name":"build","description":"","entrypoint":"scripts/build.sh","arguments":[]}]}',
      ),
    ).toEqual([{ name: 'build', description: '', entrypoint: 'scripts/build.sh', arguments: [] }]);

    expect(parseManifestScripts('not-json')).toEqual([]);
  });

  it('rejects script entrypoints outside the skill directory', () => {
    expect(() => resolveSkillScriptPath('/tmp/skills/my-skill', '../hack.sh')).toThrow(
      'Invalid script entrypoint: ../hack.sh',
    );
  });
});

describe('SkillScriptService', () => {
  it('delegates manifest reading to the file repository', async () => {
    const service = new SkillScriptService(
      {} as any,
      {
        findBySkillId: async () => [{ path: 'manifest.json', content: '{"scripts":[]}' }],
      } as any,
      {} as any,
    );

    expect(await service.getSkillScripts('skill-1')).toEqual([]);
  });
});
