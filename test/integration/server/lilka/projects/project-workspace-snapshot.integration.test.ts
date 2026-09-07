import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, mkdir, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import {
  ProjectWorkspaceBundleEntity,
  ProjectWorkspaceLineageEntity,
  ProjectWorkspacePromotionEntity,
  ProjectWorkspaceRevisionEntity,
  ProjectWorkspaceRevisionSetEntity,
} from '@/server/lilka/projects/domain/entities/project-workspace.entity';
import { ProjectWorkspaceSnapshotRepository } from '@/server/lilka/projects/domain/repositories/project-workspace-snapshot.repository';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const entities = [
  ProjectWorkspaceBundleEntity,
  ProjectWorkspaceLineageEntity,
  ProjectWorkspaceRevisionSetEntity,
  ProjectWorkspaceRevisionEntity,
  ProjectWorkspacePromotionEntity,
];
const workspaces = ProjectSnapshotSchema.parse({
  schemaVersion: 8,
  meta: { name: 'Workspace fixture', visibility: 'private', linkedAgentRefs: [], linkedAgencyRefs: [], gitOrigins: [] },
  harness: { providers: [], models: [], agents: [], agencies: [], commands: [], mcps: [], skills: [], plugins: [], tools: [], toolPacks: [] },
  memories: { profile: null, entries: [], scopeSetting: null },
  conversations: { items: [] },
  tasks: { items: [], comments: [], traces: [] },
  recordings: [],
  triggers: [],
  improvements: [],
  workspaces: {
    bundles: [{ ref: 'workspace-bundle:main', status: 'ready', schemaVersion: 1, trust: 'trusted', reviewStatus: 'approved' }],
    lineages: [
      {
        ref: 'workspace-lineage:main',
        bundleRef: 'workspace-bundle:main',
        repositoryRelativePath: 'packages/app',
        destinationBranch: 'main',
        baseSha: 'base',
        continuationHeadSha: 'head',
        status: 'active',
        pendingFeedback: false,
        trust: 'trusted',
        reviewStatus: 'approved',
      },
    ],
    revisionSets: [
      {
        ref: 'revision-set:main',
        bundleRef: 'workspace-bundle:main',
        status: 'ready',
        revisions: [{ repositoryRelativePath: 'packages/app', baseSha: 'base', headSha: 'head' }],
        trust: 'trusted',
        reviewStatus: 'approved',
      },
    ],
    promotions: [
      {
        ref: 'promotion:main',
        lineageRef: 'workspace-lineage:main',
        revisionSetRef: 'revision-set:main',
        destinationBranch: 'main',
        promotedSha: null,
        status: 'pending',
        trust: 'trusted',
        reviewStatus: 'approved',
      },
    ],
  },
}).workspaces;

let source: DataSource | undefined;
let temporaryRoot: string | undefined;

afterEach(async () => {
  if (source?.isInitialized) await source.destroy();
  if (temporaryRoot) await rm(temporaryRoot, { recursive: true, force: true });
  source = undefined;
  temporaryRoot = undefined;
});

function repository(dataSource: DataSource): ProjectWorkspaceSnapshotRepository {
  return new ProjectWorkspaceSnapshotRepository(
    dataSource.getRepository(ProjectWorkspaceBundleEntity),
    dataSource.getRepository(ProjectWorkspaceLineageEntity),
    dataSource.getRepository(ProjectWorkspaceRevisionSetEntity),
    dataSource.getRepository(ProjectWorkspaceRevisionEntity),
    dataSource.getRepository(ProjectWorkspacePromotionEntity),
  );
}

describe('Harness v8 workspace snapshot repository', () => {
  it('round-trips typed workspace aggregates idempotently and reopens a bounded repository path', async () => {
    source = await new DataSource({ type: 'sqlite', database: ':memory:', entities, synchronize: true }).initialize();
    const snapshots = repository(source);
    await snapshots.reconcile('00000000-0000-4000-8000-000000000001', workspaces, false);
    await snapshots.reconcile('00000000-0000-4000-8000-000000000001', workspaces, false);

    const exported = await snapshots.snapshot('00000000-0000-4000-8000-000000000001');
    expect(exported.bundles).toHaveLength(1);
    expect(exported.revisionSets[0]?.revisions).toEqual([{ repositoryRelativePath: 'packages/app', baseSha: 'base', headSha: 'head' }]);
    expect(exported.promotions[0]?.reviewStatus).toBe('pending');

    temporaryRoot = await mkdtemp(join(tmpdir(), 'lilka-workspace-v8-'));
    await mkdir(join(temporaryRoot, 'packages/app'), { recursive: true });
    const repositoryRelativePath = exported.lineages[0]?.repositoryRelativePath;
    if (!repositoryRelativePath) throw new Error('Expected imported workspace lineage');
    expect(await snapshots.resolveRepositoryPath(temporaryRoot, repositoryRelativePath)).toBe(
      await realpath(join(temporaryRoot, 'packages/app')),
    );
    await symlink(tmpdir(), join(temporaryRoot, 'outside'));
    await expect(snapshots.resolveRepositoryPath(temporaryRoot, 'outside')).rejects.toThrow('symlink');
  });

  it('rolls back every workspace table when reconciliation fails', async () => {
    source = await new DataSource({ type: 'sqlite', database: ':memory:', entities, synchronize: true }).initialize();
    await expect(
      source.transaction(async (manager) => {
        // Rebind explicitly because this test exercises the same transaction boundary as the snapshot unit of work.
        const transactional = new ProjectWorkspaceSnapshotRepository(
          manager.getRepository(ProjectWorkspaceBundleEntity),
          manager.getRepository(ProjectWorkspaceLineageEntity),
          manager.getRepository(ProjectWorkspaceRevisionSetEntity),
          manager.getRepository(ProjectWorkspaceRevisionEntity),
          manager.getRepository(ProjectWorkspacePromotionEntity),
        );
        await transactional.reconcile('00000000-0000-4000-8000-000000000001', workspaces, true);
        throw new Error('injected rollback');
      }),
    ).rejects.toThrow('injected rollback');
    expect(await source.getRepository(ProjectWorkspaceBundleEntity).count()).toBe(0);
  });
});
