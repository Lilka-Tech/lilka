import { describe, expect, it, mock } from 'bun:test';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { harnessOriginReviewDigest } from '@/server/lilka/harness/domain/services/harness-origin-review-digest';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('HarnessProjectionRefreshService', () => {
  it('refreshes only projects whose Harness is already configured', async () => {
    const projectRows = [
      { id: 'project-a', localFolderPath: '/workspace/a', harnessAdoptionStatus: 'adopted' },
      { id: 'project-b', localFolderPath: '/workspace/b', harnessAdoptionStatus: 'pending_review' },
      { id: 'project-c', localFolderPath: null, harnessAdoptionStatus: 'adopted' },
    ].map((project) => ({ ...project, harnessSharingEnabled: project.id !== 'project-b' }));
    const projects = {
      findAll: mock(async () => projectRows),
      findById: mock(async (id: string) => projectRows.find((project) => project.id === id) ?? null),
    };
    const snapshot = { schemaVersion: 4 };
    const snapshots = { execute: mock(async () => snapshot) };
    const filesystem = {
      readManifest: mock(async () => ({ project: { originId: 'project-a' } })),
      isConfigured: mock(async (root: string) => root === '/workspace/a/.lilka'),
    };
    const location = {
      resolveForProject: mock((project: { localFolderPath: string | null; harnessRepositoryPath?: string | null }) => {
        if (project.harnessRepositoryPath) return { harnessRoot: project.harnessRepositoryPath, mode: 'dedicated' as const };
        if (!project.localFolderPath) throw new Error('no workspace');
        return { harnessRoot: `${project.localFolderPath}/.lilka`, mode: 'project' as const };
      }),
    };
    const migration = { migrateV4: mock(async () => ({ manifest: {}, events: 0 })) };
    const dataSource = { subscribers: [] };
    const service = new HarnessProjectionRefreshService(
      projects as never,
      snapshots as never,
      filesystem as never,
      location as never,
      migration as never,
      dataSource as never,
      createPinoLoggerMock() as never,
    );

    await service.refresh();

    expect(snapshots.execute).toHaveBeenCalledTimes(1);
    expect(snapshots.execute).toHaveBeenCalledWith('project-a');
    expect(migration.migrateV4).toHaveBeenCalledWith('/workspace/a/.lilka', snapshot, 'project-a');
  });

  it('preserves a foreign Harness copied into a previously adopted project until explicit reconciliation', async () => {
    const project = { id: 'destination', localFolderPath: '/workspace/destination', harnessAdoptionStatus: 'adopted', harnessSharingEnabled: true };
    const projects = {
      findAll: mock(async () => [project]),
      findById: mock(async () => project),
      update: mock(async (_id: string, patch: object) => Object.assign(project, patch)),
    };
    const snapshots = { execute: mock(async () => ({})) };
    const filesystem = {
      root: (value: string) => value,
      isConfigured: mock(async () => true),
      readManifest: mock(async () => ({ project: { originId: 'source' } })),
    };
    const migration = { migrateV4: mock(async () => ({})) };
    const service = new HarnessProjectionRefreshService(
      projects as never,
      snapshots as never,
      filesystem as never,
      { resolveForProject: () => ({ harnessRoot: '/workspace/destination/.lilka' }) } as never,
      migration as never,
      { subscribers: [], getRepository: () => ({ findOneBy: async () => null }) } as never,
      createPinoLoggerMock() as never,
    );
    await service.refresh();
    expect(migration.migrateV4).toHaveBeenCalledTimes(1);
    expect(snapshots.execute).toHaveBeenCalledTimes(1);
    expect(project.harnessAdoptionStatus).toBe('adopted');
    expect(project.harnessSharingEnabled).toBe(true);
  });

  for (const scenario of ['approved', 'rejected', 'changed-manifest', 'other-project', 'other-root', 'awaiting-reconcile']) {
    it(`resumes an imported projection only for its exact approved origin: ${scenario}`, async () => {
      const root = '/workspace/destination/.lilka';
      const approvedManifest = { project: { originId: 'source', name: 'Imported' } };
      const manifest = scenario === 'changed-manifest' ? { project: { originId: 'source', name: 'Replaced' } } : approvedManifest;
      const digest = harnessOriginReviewDigest(scenario === 'other-root' ? '/another/root' : root, approvedManifest);
      const project = {
        id: 'destination',
        localFolderPath: '/workspace/destination',
        harnessAdoptionStatus: scenario === 'awaiting-reconcile' ? 'pending_review' : 'adopted',
        harnessSharingEnabled: true,
      };
      const projects = {
        findAll: async () => [project],
        findById: async () => project,
        update: async (_id: string, patch: object) => Object.assign(project, patch),
      };
      const findOneBy = mock(async (key: any) =>
        key.digest === digest && key.projectId === (scenario === 'other-project' ? 'other' : 'destination')
          ? { decision: scenario === 'rejected' ? 'rejected' : 'trusted' }
          : null,
      );
      const migration = { migrateV4: mock(async () => ({})) };
      const service = new HarnessProjectionRefreshService(
        projects as never,
        { execute: async () => ({}) } as never,
        { root: (value: string) => value, isConfigured: async () => true, readManifest: async () => manifest } as never,
        { resolveForProject: () => ({ harnessRoot: root }) } as never,
        migration as never,
        { subscribers: [], getRepository: () => ({ findOneBy }) } as never,
        createPinoLoggerMock() as never,
      );
      await service.refresh();
      const shouldRefresh = scenario !== 'awaiting-reconcile';
      expect(project.harnessAdoptionStatus).toBe(scenario === 'awaiting-reconcile' ? 'pending_review' : 'adopted');
      expect(migration.migrateV4).toHaveBeenCalledTimes(shouldRefresh ? 1 : 0);
    });
  }

  it('never discovers a Harness added after project creation without adoption', async () => {
    const project = { id: 'project-a', localFolderPath: '/workspace/a', harnessAdoptionStatus: 'absent', harnessSharingEnabled: false };
    const projects = { findAll: mock(async () => [project]), findById: mock(async () => project) };
    const snapshots = { execute: mock(async () => ({})) };
    const filesystem = { isConfigured: mock(async () => true) };
    const location = { resolveForProject: mock(() => ({ harnessRoot: '/workspace/a/.lilka', mode: 'project' as const })) };
    const migration = { migrateV4: mock(async () => ({})) };
    const service = new HarnessProjectionRefreshService(
      projects as never,
      snapshots as never,
      filesystem as never,
      location as never,
      migration as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
    );

    await service.refresh();
    service.invalidate('project-a');
    await service.refresh(new Set(['project-a']));

    expect(filesystem.isConfigured).not.toHaveBeenCalled();
    expect(snapshots.execute).not.toHaveBeenCalled();
    expect(migration.migrateV4).not.toHaveBeenCalled();
  });

  it('invalidates portable collections and resolves project ownership when available', () => {
    const service = new HarnessProjectionRefreshService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
    );
    const capture = (tableName: string, entity: Record<string, unknown>) =>
      (service as unknown as { captureMutation(event: unknown): void }).captureMutation({ metadata: { tableName }, entity });

    capture('tools', { projectId: 'project-tool' });
    capture('agent_entity', { originProjectId: 'project-agent' });
    capture('memory_entry_entity', { scopeType: 'project', scopeId: 'project-memory' });
    capture('message_entity', { conversationId: 'conversation-1' });

    expect([...(service as unknown as { dirtyProjects: Set<string> }).dirtyProjects]).toEqual(['project-tool', 'project-agent', '*']);
    service.onApplicationShutdown();
  });
  it('invalidates workspace state and permissions, but never private memory or secrets', () => {
    const service = new HarnessProjectionRefreshService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
    );
    const invalidate = mock();
    service.invalidate = invalidate;
    const capture = (tableName: string, entity: Record<string, unknown>) => (service as any).captureMutation({ metadata: { tableName }, entity });
    for (const table of [
      'project_workspace_bundle_entity',
      'project_workspace_lineage_entity',
      'project_workspace_revision_set_entity',
      'project_workspace_revision_entity',
      'project_workspace_promotion_entity',
      'tool_call_permission',
    ])
      capture(table, { projectId: 'project-a' });
    expect(invalidate).toHaveBeenCalledTimes(6);
    invalidate.mockClear();
    for (const table of ['memory_entry_entity', 'memory_profile_entity', 'memory_scope_setting_entity'])
      for (const scopeType of ['user', 'project']) capture(table, { scopeType, scopeId: 'legacy-memory' });
    capture('custom_tool_secret', { projectId: 'project-a' });
    capture('native_plugin_secret', { projectId: 'project-a' });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
