import { describe, expect, it } from 'bun:test';
import type { ProjectEntity } from '@server/api/projects/domain/entities/project.entity';
import { CreateProjectInputSchema, SyncProjectInputSchema } from '@server/api/projects/inbound/dtos/project.dto';
import { toMutationSuccessOutput, toProjectListOutput, toProjectOutput } from '@server/api/projects/inbound/formatters/project-response.formatter';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT, PROJECT_SNAPSHOT_SCHEMA_VERSION, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

function projectEntity(overrides: Partial<ProjectEntity> = {}): ProjectEntity {
  return {
    id: 'project-id',
    name: 'Project',
    emoji: 'P',
    description: 'Shared project',
    visibility: 'shared',
    ownerId: 'owner-id',
    snapshot: { tasks: [] },
    version: 3,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  } as ProjectEntity;
}

describe('project response formatters', () => {
  it('formats project date fields as strings', () => {
    expect(toProjectOutput(projectEntity())).toEqual({
      id: 'project-id',
      name: 'Project',
      emoji: 'P',
      description: 'Shared project',
      visibility: 'shared',
      ownerId: 'owner-id',
      role: null,
      snapshot: { tasks: [] },
      version: 3,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
  });

  it('formats project lists and mutation success responses', () => {
    expect(toProjectListOutput([projectEntity({ id: 'one' }), projectEntity({ id: 'two' })])).toMatchObject([{ id: 'one' }, { id: 'two' }]);
    expect(toMutationSuccessOutput()).toEqual({ success: true });
  });
});

describe('project API DTO schemas', () => {
  it('defaults create project snapshots to the empty canonical snapshot', () => {
    expect(CreateProjectInputSchema.parse({ name: 'Workspace' })).toMatchObject({
      name: 'Workspace',
      visibility: 'private',
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
  });

  it('rejects create project snapshots with unsupported schema versions', () => {
    expect(() =>
      CreateProjectInputSchema.parse({
        name: 'Workspace',
        snapshot: { ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 99 },
      }),
    ).toThrow();
  });

  it('requires sync snapshots to match the project snapshot schema', () => {
    expect(SyncProjectInputSchema.parse({ id: 'project-1', version: 1, snapshot: EMPTY_PROJECT_SNAPSHOT })).toEqual({
      id: 'project-1',
      version: 1,
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
  });

  it('rejects sync payloads with legacy free-form snapshots', () => {
    expect(() => SyncProjectInputSchema.parse({ id: 'project-1', version: 1, snapshot: { fresh: true } })).toThrow();
  });
});

describe('ProjectSnapshotSchema & gitOrigins', () => {
  it('accepts the canonical empty snapshot', () => {
    expect(ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT)).toEqual(EMPTY_PROJECT_SNAPSHOT);
  });

  it('accepts populated harness, memories, and conversations', () => {
    const snapshot = {
      schemaVersion: PROJECT_SNAPSHOT_SCHEMA_VERSION,
      meta: {
        name: 'Shared workspace',
        emoji: 'S',
        description: 'Team project',
        visibility: ProjectVisibility.SHARED,
        linkedAgentRefs: ['agent:agent-1'],
        linkedAgencyRefs: ['agency:agency-1'],
        remoteVersion: 2,
      },
      harness: {
        providers: [
          {
            ref: 'provider:p1',
            name: 'OpenAI compatible',
            baseUrl: 'https://example.test/v1',
            billingMode: 'metered',
            authFields: [{ target: 'header', name: 'Authorization' }],
          },
        ],
        models: [
          {
            ref: 'model:m1',
            providerRef: 'provider:p1',
            name: 'fixture-model',
            supportsTools: true,
            supportsStreaming: true,
            pricePerMTokensCachedIn: 0.5,
          },
        ],
        agents: [{ ref: 'agent:agent-1', name: 'Planner', description: 'Plans work', modelRef: 'model:m1' }],
        agencies: [{ ref: 'agency:agency-1', name: 'Delivery', description: 'Ships work', entryStepRef: null, steps: [] }],
        mcps: [],
        skills: [],
      },
      memories: {
        profile: { content: '# Project memory', active: true, version: 1, updatedAt: '2026-01-01T00:00:00.000Z' },
        entries: [{ ref: 'memory:memory-1', title: 'Preference', content: 'Use Bun', active: true, updatedAt: '2026-01-01T00:00:00.000Z' }],
        scopeSetting: { enabled: true, maxContextEntries: 8, config: null },
      },
      conversations: {
        items: [
          {
            ref: 'conversation:conversation-1',
            title: 'Kickoff',
            kind: 'agent',
            surface: 'chat',
            updatedAt: '2026-01-01T00:00:00.000Z',
            messages: [{ ref: 'message:message-1', role: 'user', content: 'Hello', createdAt: '2026-01-01T00:00:00.000Z' }],
          },
        ],
      },
      tasks: { items: [], revisions: [], comments: [], traces: [] },
      recordings: [],
      triggers: [],
      evalProposals: [],
    };

    const parsed = ProjectSnapshotSchema.parse(snapshot);
    expect(parsed.schemaVersion).toBe(PROJECT_SNAPSHOT_SCHEMA_VERSION);
    expect(parsed.meta.name).toBe('Shared workspace');
    expect(parsed.memories.entries).toHaveLength(1);
    expect(parsed.conversations.items).toHaveLength(1);
    expect(parsed.harness.providers[0].billingMode).toBe('metered');
    expect(parsed.harness.models[0].pricePerMTokensCachedIn).toBe(0.5);
  });

  it('rejects unsupported schema versions and legacy browser session collections', () => {
    expect(() => ProjectSnapshotSchema.parse({ ...EMPTY_PROJECT_SNAPSHOT, schemaVersion: 99 })).toThrow();
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, browserSessions: [] }).success).toBe(false);
  });

  it('keeps provider metadata but strips auth values and rejects private user memory', () => {
    const withProvider = structuredClone(EMPTY_PROJECT_SNAPSHOT) as any;
    withProvider.harness.providers.push({
      ref: 'provider:portable',
      name: 'Portable',
      baseUrl: 'https://provider.example/v1',
      authFields: [{ target: 'header', name: 'Authorization', prefix: 'Bearer ', value: 'must-not-travel' }],
    });
    const parsed = ProjectSnapshotSchema.parse(withProvider);
    expect(JSON.stringify(parsed)).not.toContain('must-not-travel');
    expect(parsed.harness.providers[0]?.authFields[0]).toEqual({ target: 'header', name: 'Authorization', prefix: 'Bearer ' });
    expect(ProjectSnapshotSchema.safeParse({ ...EMPTY_PROJECT_SNAPSHOT, userMemory: { profile: 'private' } }).success).toBe(false);
  });

  it('accepts snapshot meta with gitOrigins, rejects invalid URLs, and redacts embedded credentials', () => {
    const parsed = ProjectSnapshotSchema.parse({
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
    });
    expect(parsed.meta.gitOrigins).toHaveLength(1);
    expect(parsed.meta.gitOrigins[0]?.remoteUrl).toBe('https://github.com/org/backend.git');

    expect(() =>
      ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        meta: {
          ...EMPTY_PROJECT_SNAPSHOT.meta,
          gitOrigins: [{ ref: 'git-origin:bad', name: 'bad', remoteUrl: 'not-a-url', source: 'manual' }],
        },
      }),
    ).toThrow();

    const redacted = ProjectSnapshotSchema.parse({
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
    expect(redacted.meta.gitOrigins[0]?.remoteUrl).not.toContain('ghp_');
    expect(redacted.meta.gitOrigins[0]?.remoteUrl).toContain('github.com/org/repo.git');
  });
});
