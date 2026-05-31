import { describe, expect, it, mock } from 'bun:test';
import { SkillDirectoryScanner } from '@/server/lilka/skills/outbound/adapters/skill-directory.scanner';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const createScanner = (fileSystem: Record<string, unknown>) => {
  const logger = createPinoLoggerMock();
  const scanner = new SkillDirectoryScanner(logger as any);
  (scanner as any).fileSystem = {
    readdirSync: mock(() => []),
    promises: {
      stat: mock(async () => ({ isFile: () => true })),
    },
    ...fileSystem,
  };

  return { logger, scanner };
};

const createError = (code: string) => {
  const error = new Error(code) as NodeJS.ErrnoException;
  error.code = code;
  return error;
};

describe('SkillDirectoryScanner', () => {
  it('does not log an error when the skill directory already exists', () => {
    const mkdirSync = mock(() => undefined);
    const { logger, scanner } = createScanner({
      existsSync: mock(() => true),
      mkdirSync,
      statSync: mock(() => ({ isDirectory: () => true })),
    });

    expect(scanner.ensureDirectoryExists('/tmp/skills')).toBe(true);
    expect(mkdirSync).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('treats EEXIST as success only when the path is now a directory', () => {
    const { logger, scanner } = createScanner({
      existsSync: mock(() => false),
      mkdirSync: mock(() => {
        throw createError('EEXIST');
      }),
      statSync: mock(() => ({ isDirectory: () => true })),
    });

    expect(scanner.ensureDirectoryExists('/tmp/skills')).toBe(true);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('reports an existing non-directory path as an error', () => {
    const { logger, scanner } = createScanner({
      existsSync: mock(() => true),
      mkdirSync: mock(() => undefined),
      statSync: mock(() => ({ isDirectory: () => false })),
    });

    expect(scanner.ensureDirectoryExists('/tmp/skills')).toBe(false);
    expect(logger.error).toHaveBeenCalledWith({ dir: '/tmp/skills' }, 'Skill directory path exists but is not a directory');
  });

  it('continues reporting real mkdir failures', () => {
    const { logger, scanner } = createScanner({
      existsSync: mock(() => false),
      mkdirSync: mock(() => {
        throw createError('EACCES');
      }),
      statSync: mock(() => ({ isDirectory: () => false })),
    });

    expect(scanner.ensureDirectoryExists('/tmp/skills')).toBe(false);
    expect(logger.error).toHaveBeenCalledWith({ dir: '/tmp/skills', error: 'EACCES' }, 'Failed to create skill directory');
  });
});
