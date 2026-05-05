import { describe, expect, it } from 'bun:test';
import { createPromptFileCandidate, isHiddenPromptFileCandidateName, isPromptFileCandidateVisible } from '@/client/lilka/features/workspace-files';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

describe('prompt file candidates', () => {
  it('hides dotfiles from prompt suggestions', () => {
    expect(isHiddenPromptFileCandidateName('.env')).toBe(true);
    expect(isHiddenPromptFileCandidateName('.gitignore')).toBe(true);
    expect(isHiddenPromptFileCandidateName('package.json')).toBe(false);
  });

  it('keeps only visible non-directory files', () => {
    const isGitIgnoredPath = (path: string) => path === 'dist.zip';

    expect(isPromptFileCandidateVisible({ name: 'package.json', isDirectory: false }, isGitIgnoredPath)).toBe(true);
    expect(isPromptFileCandidateVisible({ name: 'src', isDirectory: true }, isGitIgnoredPath)).toBe(false);
    expect(isPromptFileCandidateVisible({ name: '.env', isDirectory: false }, isGitIgnoredPath)).toBe(false);
    expect(isPromptFileCandidateVisible({ name: 'dist.zip', isDirectory: false }, isGitIgnoredPath)).toBe(false);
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
});
