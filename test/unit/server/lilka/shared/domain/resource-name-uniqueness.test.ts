import { describe, expect, it } from 'bun:test';
import {
  buildProjectScopedResourceName,
  isResourceNameTaken,
  normalizeResourceName,
  resolveUniqueResourceName,
} from '@/server/lilka/shared/domain/resource-name-uniqueness';

describe('resource-name-uniqueness', () => {
  it('normalizes names case-insensitively', () => {
    expect(normalizeResourceName('  Foo   Bar  ')).toBe('foo bar');
  });

  it('builds project-scoped names', () => {
    expect(buildProjectScopedResourceName('Meu Projeto', 'commit')).toBe('meu-projeto/commit');
  });

  it('returns the desired name when it is free', () => {
    expect(resolveUniqueResourceName('commit', [{ id: '1', name: 'other' }])).toBe('commit');
  });

  it('prefixes with project slug when the name collides', () => {
    const name = resolveUniqueResourceName('commit', [{ id: '1', name: 'commit' }], { projectName: 'Alpha' });
    expect(name).toBe('alpha/commit');
  });

  it('adds a numeric suffix when the scoped name also collides', () => {
    const name = resolveUniqueResourceName(
      'commit',
      [{ id: '1', name: 'commit' }, { id: '2', name: 'alpha/commit' }],
      { projectName: 'Alpha' },
    );
    expect(name).toBe('alpha/commit-2');
  });

  it('detects taken names with normalization', () => {
    expect(isResourceNameTaken('Commit', [{ id: '1', name: 'commit' }])).toBe(true);
    expect(isResourceNameTaken('Commit', [{ id: '1', name: 'commit' }], '1')).toBe(false);
  });
});
