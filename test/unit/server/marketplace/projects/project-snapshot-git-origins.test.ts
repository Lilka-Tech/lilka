import { describe, expect, it } from 'bun:test';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT, PROJECT_SNAPSHOT_SCHEMA_VERSION, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

describe('ProjectSnapshotSchema gitOrigins', () => {
  it('accepts snapshot meta with gitOrigins', () => {
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      schemaVersion: PROJECT_SNAPSHOT_SCHEMA_VERSION,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        visibility: ProjectVisibility.SHARED,
        gitOrigins: [
          {
            ref: 'git-origin:abc',
            name: 'backend',
            remoteUrl: 'https://github.com/org/backend.git',
            defaultBranch: 'main',
            source: 'auto' as const,
            repositoryRelativePath: 'backend',
          },
        ],
      },
    };

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.meta.gitOrigins).toHaveLength(1);
    expect(parsed.meta.gitOrigins[0]?.remoteUrl).toBe('https://github.com/org/backend.git');
  });

  it('rejects invalid git remote URLs', () => {
    expect(() =>
      ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        meta: {
          ...EMPTY_PROJECT_SNAPSHOT.meta,
          gitOrigins: [
            {
              ref: 'git-origin:bad',
              name: 'bad',
              remoteUrl: 'not-a-url',
              source: 'manual',
            },
          ],
        },
      }),
    ).toThrow();
  });

  it('redacts credentials embedded in remote URLs', () => {
    const parsed = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        gitOrigins: [
          {
            ref: 'git-origin:secret',
            name: 'repo',
            remoteUrl: 'https://user:ghp_1234567890123456789012345678901234@github.com/org/repo.git',
            source: 'manual',
          },
        ],
      },
    });

    expect(parsed.meta.gitOrigins[0]?.remoteUrl).not.toContain('ghp_');
    expect(parsed.meta.gitOrigins[0]?.remoteUrl).toContain('github.com/org/repo.git');
  });
});
