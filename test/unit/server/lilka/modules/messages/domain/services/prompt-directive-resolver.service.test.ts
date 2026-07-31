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
});
