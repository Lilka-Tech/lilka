import { describe, expect, it } from 'bun:test';
import { buildRepositoryWorkspaceDiff } from '@/client/lilka/features/code/utils/repositoryWorkspaceDiff';

describe('buildRepositoryWorkspaceDiff', () => {
  it('returns empty changes when repository and workspace match', () => {
    const content = '#include <stdio.h>\n\nint main(void) {\n  return 0;\n}\n';
    expect(buildRepositoryWorkspaceDiff('test.c', content, content)).toEqual([]);
  });

  it('diffs repository current state against workspace content', () => {
    const repository = 'int main(void) {\n    return 0;\n}\n';
    const workspace = 'int main(void)\n{\n    printf("Hello\\n");\n    return 0;\n}\n';
    const changes = buildRepositoryWorkspaceDiff('test.c', repository, workspace);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.status).toBe('modified');
    expect(changes[0]?.hunks.some((hunk) => hunk.lines.some((line) => line.type === '+'))).toBe(true);
    expect(changes[0]?.hunks.some((hunk) => hunk.lines.some((line) => line.type === '-'))).toBe(true);
  });

  it('marks workspace-only files as added relative to an empty repository', () => {
    const changes = buildRepositoryWorkspaceDiff('test.c', '', '#include <stdio.h>\n');
    expect(changes[0]?.status).toBe('added');
    expect(changes[0]?.hunks[0]?.lines.every((line) => line.type === '+')).toBe(true);
  });
});
