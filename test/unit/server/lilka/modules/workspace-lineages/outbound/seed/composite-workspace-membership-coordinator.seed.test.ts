import { afterEach, describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CompositeWorkspaceMembershipCoordinatorSeed } from '@/server/lilka/workspace-lineages/outbound/seed/composite-workspace-membership-coordinator.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('CompositeWorkspaceMembershipCoordinatorSeed', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('re-resolves an existing conversation bundle and attaches its added lineage to the active change scope', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-membership-coordinator-'));
    const sourceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-source-'));
    roots.push(root, sourceRoot);
    await writeFile(join(root, '.lilka-workspace.json'), JSON.stringify({ repositories: [{ repositoryRelativePath: 'api' }] }));
    const bundle = {
      id: 'bundle-1',
      projectId: 'project-1',
      rootConversationId: 'conversation-1',
      activeCompositeRootPath: root,
      sourceRootPath: sourceRoot,
    };
    let resolved = 0;
    const conversations = {
      resolve: async () => {
        resolved += 1;
        await writeFile(
          join(root, '.lilka-workspace.json'),
          JSON.stringify({ repositories: [{ repositoryRelativePath: 'api' }, { repositoryRelativePath: 'web' }] }),
        );
      },
    };
    const inserted: Array<Record<string, unknown>> = [];
    const insertBuilder = {
      insert: () => insertBuilder,
      values: (value: Record<string, unknown>) => {
        inserted.push(value);
        return insertBuilder;
      },
      orIgnore: () => insertBuilder,
      execute: async () => undefined,
    };
    const scopeRepository = {
      createQueryBuilder: () => ({
        where: () => ({
          andWhere: () => ({ getMany: async () => [{ id: 'scope-1' }] }),
        }),
      }),
      increment: async () => undefined,
      update: async () => undefined,
    };
    const scopeMemberRepository = {
      find: async () => [
        {
          scopeId: 'scope-1',
          repositoryId: 'api',
          workspaceBundleId: 'bundle-1',
        },
      ],
      createQueryBuilder: () => insertBuilder,
    };
    const coordinator = new CompositeWorkspaceMembershipCoordinatorSeed(
      {
        findReconcilable: async () => [bundle],
        findById: async () => bundle,
      } as never,
      conversations as never,
      {} as never,
      {
        findByBundleId: async () => [
          {
            id: 'lineage-api',
            repositoryId: 'api',
            repositoryRelativePath: 'api',
            repositoryPath: '/project/api',
            activeWorktreePath: `${root}/api`,
            destinationBranch: 'main',
            baseSha: 'api-head',
          },
          {
            id: 'lineage-web',
            repositoryId: 'web',
            repositoryRelativePath: 'web',
            repositoryPath: '/project/web',
            activeWorktreePath: `${root}/web`,
            destinationBranch: 'main',
            baseSha: 'web-head',
          },
        ],
      } as never,
      {} as never,
      scopeRepository as never,
      scopeMemberRepository as never,
      { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
      createPinoLoggerMock() as never,
    );

    expect(await coordinator.reconcile()).toBe(1);
    expect(resolved).toBe(1);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ scopeId: 'scope-1', repositoryId: 'web', repositoryRelativePath: 'web' });
  });

  it('adopts a repository created inside the active composite root and reconciles it into the same conversation session', async () => {
    const sourceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-source-'));
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-workspace-'));
    roots.push(sourceRoot, workspaceRoot);
    await writeFile(join(workspaceRoot, '.lilka-workspace.json'), JSON.stringify({ repositories: [{ repositoryRelativePath: 'api' }] }));
    await mkdir(join(workspaceRoot, 'api'), { recursive: true });
    await writeFile(join(workspaceRoot, 'api', '.git'), 'gitdir: managed\n');
    await mkdir(join(workspaceRoot, 'new-service', '.git'), { recursive: true });
    await writeFile(join(workspaceRoot, 'new-service', 'created.txt'), 'agent repository\n');
    const bundle = {
      id: 'bundle-adopt',
      projectId: 'project-1',
      rootConversationId: 'conversation-1',
      activeCompositeRootPath: workspaceRoot,
      sourceRootPath: sourceRoot,
    };
    let resolved = 0;
    const conversations = {
      resolve: async () => {
        resolved += 1;
        expect(await readFile(join(sourceRoot, 'new-service', 'created.txt'), 'utf8')).toBe('agent repository\n');
        await mkdir(join(workspaceRoot, 'new-service'), { recursive: true });
        await writeFile(join(workspaceRoot, 'new-service', '.git'), 'gitdir: recreated-worktree\n');
        await writeFile(
          join(workspaceRoot, '.lilka-workspace.json'),
          JSON.stringify({ repositories: [{ repositoryRelativePath: 'api' }, { repositoryRelativePath: 'new-service' }] }),
        );
      },
    };
    const coordinator = new CompositeWorkspaceMembershipCoordinatorSeed(
      {
        findReconcilable: async () => [bundle],
        findById: async () => bundle,
        update: async () => bundle,
      } as never,
      conversations as never,
      {} as never,
      { findByBundleId: async () => [] } as never,
      {} as never,
      { createQueryBuilder: () => ({ where: () => ({ andWhere: () => ({ getMany: async () => [] }) }) }) } as never,
      { find: async () => [] } as never,
      { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
      createPinoLoggerMock() as never,
    );

    expect(await coordinator.reconcile()).toBe(1);
    expect(resolved).toBe(1);
    expect(await readFile(join(sourceRoot, 'new-service', 'created.txt'), 'utf8')).toBe('agent repository\n');
    expect(await readFile(join(workspaceRoot, 'new-service', '.git'), 'utf8')).toBe('gitdir: recreated-worktree\n');
  });

  it('does not overwrite a conflicting source path and degrades the bundle with an explicit error', async () => {
    const sourceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-source-'));
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-workspace-'));
    roots.push(sourceRoot, workspaceRoot);
    await writeFile(join(workspaceRoot, '.lilka-workspace.json'), JSON.stringify({ repositories: [] }));
    await mkdir(join(workspaceRoot, 'new-service', '.git'), { recursive: true });
    await writeFile(join(workspaceRoot, 'new-service', 'created.txt'), 'agent version\n');
    await mkdir(join(sourceRoot, 'new-service'), { recursive: true });
    await writeFile(join(sourceRoot, 'new-service', 'created.txt'), 'source version\n');
    const bundle = {
      id: 'bundle-conflict',
      rootConversationId: 'conversation-1',
      activeCompositeRootPath: workspaceRoot,
      sourceRootPath: sourceRoot,
    };
    const updates: Array<Record<string, unknown>> = [];
    const coordinator = new CompositeWorkspaceMembershipCoordinatorSeed(
      {
        findReconcilable: async () => [bundle],
        update: async (_id: string, input: Record<string, unknown>) => {
          updates.push(input);
          return bundle;
        },
        recordReconciliationFailure: async () => undefined,
        recordReconciliationSuccess: async () => undefined,
      } as never,
      { resolve: async () => expect.unreachable('conflicted repository must not reconcile') } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
      createPinoLoggerMock() as never,
    );

    expect(await coordinator.reconcile()).toBe(0);
    expect(await readFile(join(sourceRoot, 'new-service', 'created.txt'), 'utf8')).toBe('source version\n');
    expect(await readFile(join(workspaceRoot, 'new-service', 'created.txt'), 'utf8')).toBe('agent version\n');
    expect(updates).toEqual([expect.objectContaining({ status: 'degraded', preparationError: expect.stringContaining('new-service') })]);
    expect(await stat(join(workspaceRoot, 'new-service', '.git'))).toBeTruthy();
  });

  it('records a reconciliation failure with the error message when a bundle fails to reconcile', async () => {
    const sourceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-source-'));
    const workspaceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-workspace-'));
    roots.push(sourceRoot, workspaceRoot);
    await writeFile(join(workspaceRoot, '.lilka-workspace.json'), JSON.stringify({ repositories: [] }));
    await mkdir(join(workspaceRoot, 'new-service', '.git'), { recursive: true });
    await mkdir(join(sourceRoot, 'new-service'), { recursive: true });
    const bundle = {
      id: 'bundle-fail',
      membershipReconciliationFailureCount: 0,
      rootConversationId: 'conversation-1',
      activeCompositeRootPath: workspaceRoot,
      sourceRootPath: sourceRoot,
    };
    const recordReconciliationFailure = mock(async () => undefined);
    const recordReconciliationSuccess = mock(async () => undefined);
    const coordinator = new CompositeWorkspaceMembershipCoordinatorSeed(
      {
        findReconcilable: async () => [bundle],
        update: async () => bundle,
        recordReconciliationFailure,
        recordReconciliationSuccess,
      } as never,
      { resolve: async () => expect.unreachable('conflicted repository must not reconcile') } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
      createPinoLoggerMock() as never,
    );

    expect(await coordinator.reconcile()).toBe(0);
    expect(recordReconciliationFailure).toHaveBeenCalledWith('bundle-fail', expect.stringContaining('new-service'));
    expect(recordReconciliationSuccess).not.toHaveBeenCalled();
  });

  it('resets the failure count once a previously-failing bundle reconciles successfully', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-membership-coordinator-'));
    const sourceRoot = await mkdtemp(join(tmpdir(), 'lilka-membership-source-'));
    roots.push(root, sourceRoot);
    await writeFile(join(root, '.lilka-workspace.json'), JSON.stringify({ repositories: [{ repositoryRelativePath: 'api' }] }));
    const bundle = {
      id: 'bundle-recovering',
      membershipReconciliationFailureCount: 3,
      projectId: 'project-1',
      rootConversationId: 'conversation-1',
      activeCompositeRootPath: root,
      sourceRootPath: sourceRoot,
    };
    const recordReconciliationSuccess = mock(async () => undefined);
    const scopeMemberRepository = {
      find: async () => [],
      createQueryBuilder: () => ({ insert: () => ({ values: () => ({ orIgnore: () => ({ execute: async () => undefined }) }) }) }),
    };
    const coordinator = new CompositeWorkspaceMembershipCoordinatorSeed(
      {
        findReconcilable: async () => [bundle],
        findById: async () => bundle,
        recordReconciliationFailure: mock(async () => undefined),
        recordReconciliationSuccess,
      } as never,
      { resolve: async () => undefined } as never,
      {} as never,
      { findByBundleId: async () => [] } as never,
      {} as never,
      { createQueryBuilder: () => ({ where: () => ({ andWhere: () => ({ getMany: async () => [] }) }) }) } as never,
      scopeMemberRepository as never,
      { runExclusive: async (_key: string, operation: () => Promise<unknown>) => operation() } as never,
      createPinoLoggerMock() as never,
    );

    expect(await coordinator.reconcile()).toBe(0);
    expect(recordReconciliationSuccess).toHaveBeenCalledWith('bundle-recovering');
  });
});
