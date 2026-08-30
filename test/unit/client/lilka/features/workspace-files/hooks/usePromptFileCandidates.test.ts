import { describe, expect, it } from 'bun:test';
import {
  createPromptFileCandidate,
  getPromptMentionDirectory,
  isHiddenPromptFileCandidateName,
  isPromptFileCandidateVisible,
} from '@/client/lilka/features/workspace-files';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

describe('prompt file candidates', () => {
  it('hides dotfiles from prompt suggestions', () => {
    expect(isHiddenPromptFileCandidateName('.env')).toBe(true);
    expect(isHiddenPromptFileCandidateName('.gitignore')).toBe(true);
    expect(isHiddenPromptFileCandidateName('package.json')).toBe(false);
  });

  it('keeps visible files and directories', () => {
    const isGitIgnoredPath = (path: string) => path === 'dist.zip';

    expect(isPromptFileCandidateVisible({ name: 'package.json', isDirectory: false }, isGitIgnoredPath)).toBe(true);
    expect(isPromptFileCandidateVisible({ name: 'src', isDirectory: true }, isGitIgnoredPath)).toBe(true);
    expect(isPromptFileCandidateVisible({ name: '.env', isDirectory: false }, isGitIgnoredPath)).toBe(false);
    expect(isPromptFileCandidateVisible({ name: 'dist.zip', isDirectory: false }, isGitIgnoredPath)).toBe(false);
  });

  it('derives the directory being browsed from a trailing mention', () => {
    expect(getPromptMentionDirectory('look at @')).toBe('');
    expect(getPromptMentionDirectory('look at @src/')).toBe('src');
    expect(getPromptMentionDirectory('look at @src/client/Chat')).toBe('src/client');
    expect(getPromptMentionDirectory('look at @src/client then')).toBe('');
  });

  it('carries resolved icon data into the prompt candidate', () => {
    const icon: ResolvedIcon = { type: 'svg', src: 'data:image/svg+xml;base64,abc', label: 'TypeScript' };

    expect(createPromptFileCandidate({ name: 'index.ts', isDirectory: false }, 'Code', icon)).toEqual({
      path: 'index.ts',
      name: 'index.ts',
      isDirectory: false,
      icon: 'Code',
      resolvedIcon: icon,
    });
  });

  it('builds nested candidate paths', () => {
    expect(createPromptFileCandidate({ name: 'Chat.tsx', isDirectory: false }, 'Code', undefined, 'src/client')).toMatchObject({
      path: 'src/client/Chat.tsx',
      name: 'Chat.tsx',
    });
  });
});
