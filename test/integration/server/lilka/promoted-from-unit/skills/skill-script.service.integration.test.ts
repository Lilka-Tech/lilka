import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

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

  let skillRoot = '';

  afterEach(() => {
    if (skillRoot) rmSync(skillRoot, { recursive: true, force: true });
    skillRoot = '';
  });

  it('executes a structured JavaScript draft without a handwritten shebang or shell interpolation', async () => {
    skillRoot = join(tmpdir(), `lilka-skill-${crypto.randomUUID()}`);
    const previous = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = skillRoot;
    const skillDir = join(skillRoot, 'skills', 'projects', 'project-1', 'my-skill');
    mkdirSync(join(skillDir, 'scripts'), { recursive: true });
    writeFileSync(join(skillDir, 'scripts', 'run.js'), 'console.log(process.argv[2])', { mode: 0o600 });
    try {
      const service = new SkillScriptService(
        createPinoLoggerMock() as never,
        { findById: async () => ({ id: 'skill-1', name: 'my-skill', originProjectId: 'project-1' }) } as never,
        {
          findBySkillId: async () => [
            {
              path: 'manifest.json',
              content: JSON.stringify({
                scripts: [
                  {
                    name: 'run',
                    description: 'Marker only',
                    entrypoint: 'scripts/run.js',
                    arguments: [{ name: 'message', type: 'string', required: true, description: 'Marker' }],
                  },
                ],
              }),
            },
          ],
        } as never,
        { syncToFilesystem: async () => {} } as never,
        { execAsync: (command: string, args: string[]) => promisify(execFile)(command, args) } as never,
      );
      const result = await service.executeScript('skill-1', 'run', { message: 'QA_MARKER_á_$(literal)' });
      expect(result.stdout.trim()).toBe('QA_MARKER_á_$(literal)');
    } finally {
      if (previous === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previous;
    }
  });
  it('passes runtime env with resolved project secrets to the script executor', async () => {
    skillRoot = join(tmpdir(), `lilka-skill-${crypto.randomUUID()}`);
    const skillDir = join(skillRoot, 'skills', 'projects', 'project-1', 'my-skill');
    mkdirSync(join(skillDir, 'scripts'), { recursive: true });
    const scriptPath = join(skillDir, 'scripts', 'run.sh');
    writeFileSync(scriptPath, '#!/bin/sh\necho ok\n', 'utf8');
    chmodSync(scriptPath, 0o755);

    const previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = skillRoot;

    let capturedEnv: Record<string, string> | undefined;
    let capturedScope: { userId: string; projectId?: string } | undefined;
    const service = new SkillScriptService(
      createPinoLoggerMock() as any,
      { findById: async () => ({ id: 'skill-1', name: 'my-skill', originProjectId: 'project-1' }) } as any,
      {
        findBySkillId: async () => [
          {
            path: 'manifest.json',
            content: '{"scripts":[{"name":"run","description":"","entrypoint":"scripts/run.sh","arguments":[]}]}',
          },
        ],
      } as any,
      { syncToFilesystem: async () => {} } as any,
      {
        execAsync: async (_command: string, _args: string[], options?: { env?: Record<string, string> }) => {
          capturedEnv = options?.env;
          return { stdout: 'ok', stderr: '' };
        },
      } as any,
      {
        resolveEnv: async (env: Record<string, string>, scope: { userId: string; projectId?: string }) => {
          capturedScope = scope;
          return { env: { ...env, OPENAI_API_KEY: 'resolved-from-vault' }, unresolved: [] };
        },
      } as any,
      { execute: async () => ({ id: 'user-1', activeAccountId: 'user-1' }) } as any,
    );

    try {
      await service.executeScript('skill-1', 'run', {});
    } finally {
      if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    }

    expect(capturedEnv?.OPENAI_API_KEY).toBe('resolved-from-vault');
    expect(capturedScope).toEqual({ userId: 'user-1', projectId: 'project-1' });
  });
});
