import { describe, expect, it } from 'bun:test';
import { PromptDirectiveFileMentionError, PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createService(fileContentOverrides: Record<string, any> = {}) {
  return new PromptDirectiveResolverService(
    createPinoLoggerMock() as any,
    { queryCommandById: async () => null, queryCommands: async () => [] } as any,
    { querySkills: async () => [] } as any,
    {
      stat: async () => ({ size: 12, isFile: true }),
      readText: async (path: string) => `content for ${path}`,
      ...fileContentOverrides,
    } as any,
  );
}

describe('PromptDirectiveResolverService', () => {
  it('removes every repeated skill directive while attaching its procedure only once', async () => {
    const skill = { id: 'shared', name: 'Shared', files: [{ path: 'SKILL.md', content: 'EXPLICIT PROCEDURE' }] };
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      { queryCommands: async () => [] } as any,
      { querySkills: async () => [skill] } as any,
      {} as any,
    );
    const result = await service.resolve('Start //Shared then //Shared finish');
    expect(result.prompt).toBe('Start then finish');
    expect(result.explicitSkills).toHaveLength(1);
    expect(result.parts).toHaveLength(1);
    expect(result.parts[0]).toMatchObject({ url: 'skill://shared/SKILL.md', textPreview: 'EXPLICIT PROCEDURE' });
  });

  it('resolves the selected project command by stable id and records safe provenance', async () => {
    const command = {
      id: '00000000-0000-0000-0000-000000000201',
      projectId: '00000000-0000-0000-0000-000000000101',
      name: 'deploy-prod',
      description: 'Deploy',
      inputTemplate: 'TARGET={{input}}; COPY={{input}}',
    };
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      { queryCommandById: async () => command, queryCommands: async () => [command] } as any,
      { querySkills: async () => [] } as any,
      { stat: async () => ({ size: 0, isFile: true }), readText: async () => '' } as any,
    );

    const result = await service.resolve('/deploy-prod api', command.projectId as any, command.id as any, 'harness');
    expect(result.prompt).toBe('TARGET=api; COPY=api');
    expect(result.originalPrompt).toBe('/deploy-prod api');
    expect(result.appliedCommandProvenance).toMatchObject({ commandId: command.id, projectId: command.projectId, name: 'deploy-prod' });
    expect(result.appliedCommandProvenance?.templateHash).toHaveLength(64);
  });

  it('keeps a selected ACP native command intact despite a homonymous Harness command', async () => {
    let queried = false;
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      {
        queryCommandById: async () => null,
        queryCommands: async () => {
          queried = true;
          return [];
        },
      } as any,
      { querySkills: async () => [] } as any,
      { stat: async () => ({ size: 0, isFile: true }), readText: async () => '' } as any,
    );
    const result = await service.resolve('/deploy api', '00000000-0000-0000-0000-000000000101' as any, null, 'acp-native');
    expect(queried).toBe(false);
    expect(result.prompt).toBe('/deploy api');
    expect(result.appliedCommand).toBeUndefined();
  });

  it('fails a stale Harness selection instead of silently forwarding slash text', async () => {
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      {
        queryCommandById: async () => {
          throw new Error('Command not found in active project');
        },
        queryCommands: async () => [],
      } as any,
      { querySkills: async () => [] } as any,
      { stat: async () => ({ size: 0, isFile: true }), readText: async () => '' } as any,
    );

    await expect(
      service.resolve('/deploy api', '00000000-0000-0000-0000-000000000101' as any, '00000000-0000-0000-0000-000000000201' as any, 'harness'),
    ).rejects.toThrow('Command not found in active project');
  });

  it('rejects a selected Harness command without a project instead of dropping its identity', async () => {
    await expect(createService().resolve('/deploy input', undefined, '00000000-0000-0000-0000-000000000201' as any, 'harness')).rejects.toThrow('project');
  });

  it('defines template expansion, manual variants and longest-name boundaries', async () => {
    const projectId = '00000000-0000-0000-0000-000000000101';
    const commands = [
      { id: 'short', projectId, name: 'Deploy', description: 'Short', inputTemplate: 'SHORT={{input}}' },
      { id: 'long', projectId, name: 'Deploy Prod', description: 'Long', inputTemplate: 'LONG={{input}};COPY={{input}}' },
      { id: 'append', projectId, name: 'Append', description: 'Append', inputTemplate: 'HEADER' },
      { id: 'plain', projectId, name: 'Plain', description: 'Plain description', inputTemplate: null },
    ];
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      { queryCommands: async () => commands } as any,
      { querySkills: async () => [] } as any,
      {} as any,
    );
    for (const name of ['DEPLOY PROD', 'deploy-prod', 'deploy_prod'])
      expect((await service.resolve('/' + name + ' api', projectId as any)).prompt).toBe('LONG=api;COPY=api');
    expect((await service.resolve('/DeployProduction api', projectId as any)).prompt).toBe('/DeployProduction api');
    expect((await service.resolve('Explain /Deploy api', projectId as any)).appliedCommand).toBeUndefined();
    expect((await service.resolve('/Append api', projectId as any)).prompt).toBe('HEADER\napi');
    expect((await service.resolve('/Plain api', projectId as any)).prompt).toBe('Comando: Plain\n\nDescrição: Plain description\n\nEntrada do usuário:\napi');
  });

  it('rejects a renamed picker selection but keeps raw command-task input valid', async () => {
    const command = { id: 'selected', projectId: 'project', name: 'Renamed', description: 'Current name', inputTemplate: 'VALUE={{input}}' };
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      { queryCommandById: async () => command } as any,
      { querySkills: async () => [] } as any,
      {} as any,
    );
    await expect(service.resolve('/OldName payload', 'project' as any, 'selected' as any, 'harness')).rejects.toThrow('selection');
    expect((await service.resolve('/raw-path', 'project' as any, 'selected' as any)).prompt).toBe('VALUE=/raw-path');
    command.name = 'Deploy';
    await expect(service.resolve('/Deploy Prod payload', 'project' as any, 'selected' as any, 'harness', 'Deploy Prod')).rejects.toThrow('selection');
  });

  it('expands Command before Skill and File directives in both template and input', async () => {
    const command = {
      id: 'selected',
      projectId: 'project',
      name: 'Compose',
      description: 'Composed',
      inputTemplate: '//Template Skill @template.txt RUN {{input}}',
    };
    const skills = [
      { id: 'template-skill', name: 'Template Skill', files: [{ path: 'SKILL.md', content: 'TEMPLATE_SKILL_CONTENT' }] },
      { id: 'input-skill', name: 'Input Skill', files: [{ path: 'SKILL.md', content: 'INPUT_SKILL_CONTENT' }] },
    ];
    const readPaths: string[] = [];
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      { queryCommandById: async () => command } as any,
      { querySkills: async () => skills } as any,
      {
        stat: async () => ({ isFile: true, size: 12 }),
        readText: async (path: string) => {
          readPaths.push(path);
          return 'FILE:' + path;
        },
      } as any,
    );
    const result = await service.resolve('/Compose payload //Input Skill @input.txt', 'project' as any, 'selected' as any, 'harness');
    expect(result.prompt).toBe('RUN payload');
    expect(result.explicitSkills.map((skill) => skill.id)).toEqual(['template-skill', 'input-skill']);
    expect(result.parts.map((part) => (part.type === 'file' ? part.url : null))).toEqual([
      'skill://template-skill/SKILL.md',
      'skill://input-skill/SKILL.md',
      'file://template.txt',
      'file://input.txt',
    ]);
    expect(readPaths).toEqual(['template.txt', 'input.txt']);
  });

  it('does not query slash commands outside a project', async () => {
    let queried = false;
    const service = new PromptDirectiveResolverService(
      createPinoLoggerMock() as any,
      {
        queryCommandById: async () => {
          queried = true;
          return null;
        },
        queryCommands: async () => {
          queried = true;
          return [];
        },
      } as any,
      { querySkills: async () => [] } as any,
      { stat: async () => ({ size: 0, isFile: true }), readText: async () => '' } as any,
    );

    const result = await service.resolve('/deploy production');
    expect(queried).toBe(false);
    expect(result.prompt).toBe('/deploy production');
  });

  it('rejects too many file mentions before reading file contents', async () => {
    const readPaths: string[] = [];
    const service = createService({
      readText: async (path: string) => {
        readPaths.push(path);
        return 'content';
      },
    });

    try {
      await service.resolve('@a.ts @b.ts @c.ts @d.ts @e.ts @f.ts @g.ts @h.ts @i.ts');
      throw new Error('Expected too many file mentions to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(PromptDirectiveFileMentionError);
      expect((error as PromptDirectiveFileMentionError).directiveCode).toBe('PROMPT_DIRECTIVE_TOO_MANY_FILES');
      expect((error as PromptDirectiveFileMentionError).displayMessage).toBe('Too many file mentions. Maximum allowed is 8.');
      expect((error as PromptDirectiveFileMentionError).cause).toMatchObject({
        promptDirectiveError: true,
        code: 'PROMPT_DIRECTIVE_TOO_MANY_FILES',
        displayMessage: 'Too many file mentions. Maximum allowed is 8.',
      });
    }

    expect(readPaths).toEqual([]);
  });

  it('counts duplicate file mentions against the file mention limit', async () => {
    const statPaths: string[] = [];
    const readPaths: string[] = [];
    const service = createService({
      stat: async (path: string) => {
        statPaths.push(path);
        return { size: 12, isFile: true };
      },
      readText: async (path: string) => {
        readPaths.push(path);
        return 'content';
      },
    });

    await expect(service.resolve('@a.ts @a.ts @a.ts @a.ts @a.ts @a.ts @a.ts @a.ts @a.ts')).rejects.toMatchObject({
      directiveCode: 'PROMPT_DIRECTIVE_TOO_MANY_FILES',
    });

    expect(statPaths).toEqual([]);
    expect(readPaths).toEqual([]);
  });

  it('rejects large file mentions before reading file contents', async () => {
    const readPaths: string[] = [];
    const service = createService({
      stat: async () => ({ size: 128 * 1024 + 1, isFile: true }),
      readText: async (path: string) => {
        readPaths.push(path);
        return 'content';
      },
    });

    try {
      await service.resolve('@big.ts');
      throw new Error('Expected large file mention to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(PromptDirectiveFileMentionError);
      expect((error as PromptDirectiveFileMentionError).directiveCode).toBe('PROMPT_DIRECTIVE_FILE_TOO_LARGE');
      expect((error as PromptDirectiveFileMentionError).displayMessage).toBe('File mention is too large. Maximum allowed size is 131072 bytes.');
    }

    expect(readPaths).toEqual([]);
  });

  it('rejects file mention content that exceeds the character limit before returning prompt parts', async () => {
    const service = createService({
      stat: async () => ({ size: 12, isFile: true }),
      readText: async () => 'x'.repeat(128 * 1024 + 1),
    });

    try {
      await service.resolve('@large-content.ts');
      throw new Error('Expected large file content to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(PromptDirectiveFileMentionError);
      expect((error as PromptDirectiveFileMentionError).directiveCode).toBe('PROMPT_DIRECTIVE_FILE_TOO_LARGE');
      expect((error as PromptDirectiveFileMentionError).displayMessage).toBe('File mention is too large. Maximum allowed content length is 131072 characters.');
    }
  });

  it('rejects invalid file mention paths before stat or read', async () => {
    const statPaths: string[] = [];
    const readPaths: string[] = [];
    const service = createService({
      stat: async (path: string) => {
        statPaths.push(path);
        return { size: 12, isFile: true };
      },
      readText: async (path: string) => {
        readPaths.push(path);
        return 'content';
      },
    });

    try {
      await service.resolve('@../secret.ts');
      throw new Error('Expected invalid file mention path to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(PromptDirectiveFileMentionError);
      expect((error as PromptDirectiveFileMentionError).directiveCode).toBe('PROMPT_DIRECTIVE_INVALID_FILE_PATH');
      expect((error as PromptDirectiveFileMentionError).displayMessage).toBe('Invalid file mention path: ../secret.ts');
    }

    expect(statPaths).toEqual([]);
    expect(readPaths).toEqual([]);
  });

  it('preserves unquoted @tokens as literal text when the target path does not exist (ENOENT)', async () => {
    const readPaths: string[] = [];
    const service = createService({
      stat: async (path: string) => {
        if (path === 'src/app.ts') return { size: 24, isFile: true };
        throw new Error(`Invalid path — ENOENT: no such file or directory, lstat '/repo/${path}'`);
      },
      readText: async (path: string) => {
        readPaths.push(path);
        return `FILE:${path}`;
      },
    });

    const result = await service.resolve('Remove // @ts-ignore and @Injectable() in @src/app.ts');
    expect(result.prompt).toBe('Remove // @ts-ignore and @Injectable() in');
    expect(result.fileMentions).toEqual(['src/app.ts']);
    expect(readPaths).toEqual(['src/app.ts']);
  });

  it('still rejects explicitly quoted @"missing.ts" file mentions when ENOENT occurs', async () => {
    const service = createService({
      stat: async (path: string) => {
        throw new Error(`Invalid path — ENOENT: no such file or directory, lstat '/repo/${path}'`);
      },
    });

    await expect(service.resolve('Check @"missing.ts"')).rejects.toThrow('ENOENT');
  });
});
