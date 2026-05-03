import { describe, expect, it } from 'bun:test';
import { createCoworkGitIgnoredPathMatcher } from '@/client/lilka/features/cowork/coworkGitIgnoredPaths';

describe('createCoworkGitIgnoredPathMatcher', () => {
  it('matches ignored files and ignored folder descendants relative to the listed folder', () => {
    const isIgnored = createCoworkGitIgnoredPathMatcher('/repo', ['dist/', 'src/debug.log']);

    expect(isIgnored('/repo/dist')).toBe(true);
    expect(isIgnored('/repo/dist/bundle.js')).toBe(true);
    expect(isIgnored('/repo/src/debug.log')).toBe(true);
    expect(isIgnored('/repo/src/app.ts')).toBe(false);
  });

  it('treats current ignored folder markers as hiding listed children', () => {
    const isIgnored = createCoworkGitIgnoredPathMatcher('/repo/dist', ['./']);

    expect(isIgnored('/repo/dist/bundle.js')).toBe(true);
  });

  it('uses ignored porcelain entries when ls-files returns no ignored paths', () => {
    const isIgnored = createCoworkGitIgnoredPathMatcher('/repo', [], [{ path: 'coverage/', ignored: true }]);

    expect(isIgnored('/repo/coverage/report.html')).toBe(true);
    expect(isIgnored('/repo/src/app.ts')).toBe(false);
  });

  it('keeps files omitted by gitignore negation visible because Git is the source of ignored paths', () => {
    const isIgnored = createCoworkGitIgnoredPathMatcher('/repo', ['dist/app.js', 'debug.log']);

    expect(isIgnored('/repo/dist/app.js')).toBe(true);
    expect(isIgnored('/repo/dist/keep.js')).toBe(false);
    expect(isIgnored('/repo/important.log')).toBe(false);
  });
});
