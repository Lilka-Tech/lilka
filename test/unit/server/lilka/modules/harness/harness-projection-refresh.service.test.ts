import { describe, expect, it, mock, setSystemTime } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationRepositoryAdapter } from '@/server/lilka/conversations/outbound/adapters/conversation.repository.adapter';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { harnessOriginReviewDigest } from '@/server/lilka/harness/domain/services/harness-origin-review-digest';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { createLilkaSqliteDataSource } from '../../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('HarnessProjectionRefreshService', () => {
  it('does not queue another projection when a poll overlaps an in-flight refresh', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const findAll = mock(async () => {
      entered();
      await held;
      return [];
    });
    const service = new HarnessProjectionRefreshService(
      { findAll } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
    );
    const first = service.refresh();
    await started;
    await service.refresh();
    expect((service as unknown as { rerun: boolean }).rerun).toBe(false);
    release();
    await first;
    expect(findAll).toHaveBeenCalledTimes(1);
    service.onApplicationShutdown();
  });

  it('does not rebuild an unchanged legacy project on every filesystem poll', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-legacy-poll-'));
    const project = { id: 'legacy', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const snapshots = { execute: mock(async () => ({ id: 'snapshot' })) };
    const migration = { migrateV4: mock(async () => {}) };
    const service = new HarnessProjectionRefreshService(
      { findAll: async () => [project], findById: async () => project } as never,
      snapshots as never,
      { isConfigured: async () => true, readManifest: async () => ({}) } as never,
      { resolveForProject: () => ({ harnessRoot: root }), resolvePortableForProject: async () => null } as never,
      migration as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
    );
    try {
      await writeFile(join(root, 'manifest.yaml'), 'first');
      await service.refresh();
      await service.refresh();
      expect(snapshots.execute).toHaveBeenCalledTimes(1);
      await writeFile(join(root, 'manifest.yaml'), 'second content');
      await service.refresh();
      expect(snapshots.execute).toHaveBeenCalledTimes(2);
      expect(migration.migrateV4).toHaveBeenCalledTimes(2);
    } finally {
      service.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports history failures for the affected project/root until a complete refresh succeeds', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-history-error-'));
    const project = {
      id: 'local',
      localFolderPath: root,
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'adopted',
    };
    const location = { root, mode: 'workspace', migrationState: 'migrated' };
    const roots = { resolveForProject: async () => location };
    const manifests = {
      read: async () => ({
        resources: [],
        extensions: {},
        migration: {},
        checkpoint: { reconciledAt: null },
      }),
    };
    const configuration = { inspect: async () => [] };
    const sync = new PortableSyncStateService(roots as never, manifests as never, configuration as never);
    let historyError: Error | null = new Error('Portable conversation metadata conflict: conversation-1');
    const service = new HarnessProjectionRefreshService(
      {
        findAll: async () => [project],
        findById: async () => project,
      } as never,
      {} as never,
      {} as never,
      {
        resolveForProject: () => ({ harnessRoot: root }),
        resolvePortableForProject: async () => location,
      } as never,
      {} as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
      undefined,
      {
        projectProject: async () => {
          if (historyError) throw historyError;
        },
      } as never,
      { synchronize: async () => ({ conflicts: [] }) } as never,
      {} as never,
    );
    Object.assign(service, { portableSyncState: sync });
    try {
      await writeFile(join(root, 'lilka.json'), '{}');
      await service.refresh();
      const failed = await sync.inspect(project, true);
      expect(failed.error).toBe(historyError.message);
      expect(failed.conflicts).toBe(1);
      expect((await sync.inspect({ ...project, id: 'unrelated-project' }, true)).error).toBeNull();
      expect((await sync.inspect(project, false)).error).toBeNull();
      const originalRoot = location.root;
      location.root = join(root, 'different-root');
      expect((await sync.inspect(project, true)).error).toBeNull();
      location.root = originalRoot;
      historyError = null;
      await writeFile(join(root, 'lilka.json'), JSON.stringify({ revision: 'resolved' }));
      await service.refresh();
      expect((await sync.inspect(project, true)).error).toBeNull();
      expect((await sync.inspect(project, true)).conflicts).toBe(0);
    } finally {
      service.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each(['filesystem', 'local'])('retries a real %s change immediately after maximum backoff while ignoring unchanged self-invalidations', async (change) => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-backoff-'));
    const db = await createLilkaSqliteDataSource().initialize();
    const project = {
      id: 'local',
      localFolderPath: root,
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'adopted',
    };
    const conversations = new ConversationRepositoryAdapter(db.getRepository(ConversationEntity), createPinoLoggerMock());
    const conversation = await conversations.createConversation({
      title: 'Conflicting title',
      kind: ConversationKind.AGENT,
      projectId: project.id as never,
    });
    let attempts = 0;
    const projectProject = mock(async () => {
      await writeFile(join(root, 'agents.md'), `# Projection attempt ${++attempts}`);
      // Reconciliation itself writes private activity and triggers TypeORM subscribers.
      // Those notifications must not cancel its own failure cooldown.
      await conversations.updateConversation(conversation.id, {
        updatedAt: new Date(),
      });
      const local = await conversations.findConversationById(conversation.id);
      const shared = JSON.parse(await readFile(join(root, 'lilka.json'), 'utf8'));
      if (local.title !== 'Reviewed title' && shared.title !== 'Reviewed title') throw new Error('Portable conversation metadata conflict: pending review');
    });
    const service = new HarnessProjectionRefreshService(
      {
        findAll: async () => [project],
        findById: async () => project,
      } as never,
      {} as never,
      {} as never,
      {
        resolveForProject: () => ({ harnessRoot: root }),
        resolvePortableForProject: async () => ({
          root,
          migrationState: 'migrated',
        }),
      } as never,
      {} as never,
      db,
      createPinoLoggerMock(),
      undefined,
      { projectProject } as never,
      { synchronize: async () => ({ conflicts: [] }) } as never,
      {} as never,
    );
    try {
      await writeFile(join(root, 'lilka.json'), JSON.stringify({ title: 'Conflicting title' }));
      let time = new Date('2030-01-01T00:00:00.000Z').getTime();
      setSystemTime(time);
      service.onApplicationBootstrap();
      await service.refresh();
      for (const delay of [5_000, 10_000, 20_000, 40_000, 80_000, 160_000]) {
        time += delay;
        setSystemTime(time);
        await service.refresh();
      }
      expect(projectProject).toHaveBeenCalledTimes(7);
      // At this point the unchanged failure has a five-minute cooldown.
      service.invalidate(project.id);
      await service.refresh();
      await service.refresh(new Set([project.id]));
      expect(projectProject).toHaveBeenCalledTimes(7);
      if (change === 'filesystem') await writeFile(join(root, 'lilka.json'), JSON.stringify({ title: 'Reviewed title' }));
      else
        await conversations.updateConversation(conversation.id, {
          title: 'Reviewed title',
        });
      await service.refresh();
      expect(projectProject).toHaveBeenCalledTimes(8);
      expect(Date.now()).toBe(time);
    } finally {
      service.onApplicationShutdown();
      setSystemTime();
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('skips unchanged polling but processes wildcard local invalidations', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-wildcard-'));
    const project = {
      id: 'local',
      localFolderPath: root,
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'adopted',
    };
    const projectProject = mock(async () => undefined);
    const service = new HarnessProjectionRefreshService(
      {
        findAll: async () => [project],
        findById: async () => project,
      } as never,
      {} as never,
      {} as never,
      {
        resolveForProject: () => ({ harnessRoot: root }),
        resolvePortableForProject: async () => ({
          root,
          migrationState: 'migrated',
        }),
      } as never,
      {} as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
      undefined,
      { projectProject } as never,
      { synchronize: async () => ({ conflicts: [] }) } as never,
      {} as never,
    );
    const state = new LocalBootstrapState();
    Object.assign(service, { bootstrapState: state });
    try {
      await service.refresh();
      expect(projectProject).not.toHaveBeenCalled();
      state.markComplete();
      await service.refresh();
      await service.refresh();
      expect(projectProject).toHaveBeenCalledTimes(1);
      (service as any).dirtyProjects.add('*');
      await (service as any).refreshDirty();
      expect(projectProject).toHaveBeenCalledTimes(2);
    } finally {
      service.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refreshes only projects whose Harness is already configured', async () => {
    const projectRows = [
      {
        id: 'project-a',
        localFolderPath: '/workspace/a',
        harnessAdoptionStatus: 'adopted',
      },
      {
        id: 'project-b',
        localFolderPath: '/workspace/b',
        harnessAdoptionStatus: 'pending_review',
      },
      {
        id: 'project-c',
        localFolderPath: null,
        harnessAdoptionStatus: 'adopted',
      },
    ].map((project) => ({
      ...project,
      harnessSharingEnabled: project.id !== 'project-b',
    }));
    const projects = {
      findAll: mock(async () => projectRows),
      findById: mock(async (id: string) => projectRows.find((project) => project.id === id) ?? null),
    };
    const snapshot = { schemaVersion: 4 };
    const snapshots = { execute: mock(async () => snapshot) };
    const filesystem = {
      readManifest: mock(async () => ({ project: { originId: 'project-a' } })),
      isConfigured: mock(async (root: string) => root === '/workspace/a/.agents'),
    };
    const location = {
      resolveForProject: mock((project: { localFolderPath: string | null; harnessRepositoryPath?: string | null }) => {
        if (project.harnessRepositoryPath)
          return {
            harnessRoot: project.harnessRepositoryPath,
            mode: 'dedicated' as const,
          };
        if (!project.localFolderPath) throw new Error('no workspace');
        return {
          harnessRoot: `${project.localFolderPath}/.agents`,
          mode: 'project' as const,
        };
      }),
    };
    const migration = {
      migrateV4: mock(async () => ({ manifest: {}, events: 0 })),
    };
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
    expect(migration.migrateV4).toHaveBeenCalledWith('/workspace/a/.agents', snapshot, 'project-a');
  });

  it('preserves a foreign Harness copied into a previously adopted project until explicit reconciliation', async () => {
    const project = {
      id: 'destination',
      localFolderPath: '/workspace/destination',
      harnessAdoptionStatus: 'adopted',
      harnessSharingEnabled: true,
    };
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
      {
        resolveForProject: () => ({
          harnessRoot: '/workspace/destination/.agents',
        }),
      } as never,
      migration as never,
      {
        subscribers: [],
        getRepository: () => ({ findOneBy: async () => null }),
      } as never,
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
      const root = '/workspace/destination/.agents';
      const approvedManifest = {
        project: { originId: 'source', name: 'Imported' },
      };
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
        {
          root: (value: string) => value,
          isConfigured: async () => true,
          readManifest: async () => manifest,
        } as never,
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
    const project = {
      id: 'project-a',
      localFolderPath: '/workspace/a',
      harnessAdoptionStatus: 'absent',
      harnessSharingEnabled: false,
    };
    const projects = {
      findAll: mock(async () => [project]),
      findById: mock(async () => project),
    };
    const snapshots = { execute: mock(async () => ({})) };
    const filesystem = { isConfigured: mock(async () => true) };
    const location = {
      resolveForProject: mock(() => ({
        harnessRoot: '/workspace/a/.agents',
        mode: 'project' as const,
      })),
    };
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

  it('invalidates only the owning project for a conversation message', async () => {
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
      (service as unknown as { captureMutation(event: unknown): void }).captureMutation({
        metadata: { tableName },
        entity,
        manager: {
          getRepository: () => ({
            findOne: async () => ({ projectId: 'project-message' }),
          }),
        },
      });

    capture('tools', { projectId: 'project-tool' });
    capture('agent_entity', { originProjectId: 'project-agent' });
    capture('memory_entry_entity', {
      scopeType: 'project',
      scopeId: 'project-memory',
    });
    capture('message_entity', { conversationId: 'conversation-1' });
    await Promise.resolve();

    expect([...(service as unknown as { dirtyProjects: Set<string> }).dirtyProjects]).toEqual(['project-tool', 'project-agent', 'project-message']);
    service.onApplicationShutdown();
  });
  it('does not schedule another refresh for writes imported by the projection itself', () => {
    const service = new HarnessProjectionRefreshService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { subscribers: [] } as never,
      createPinoLoggerMock() as never,
    );
    const internal = service as unknown as {
      projectionContext: { run<T>(value: boolean, callback: () => T): T };
      captureMutation(event: unknown): void;
      dirtyProjects: Set<string>;
    };
    internal.projectionContext.run(true, () =>
      internal.captureMutation({ metadata: { tableName: 'agent_entity' }, entity: { projectId: 'imported-project' } }),
    );
    expect([...internal.dirtyProjects]).toEqual([]);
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

  it('drains an in-flight refresh before shutdown so it cannot query a closed handle', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-drain-'));
    const project = {
      id: 'local',
      localFolderPath: root,
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'adopted',
    };
    let release!: () => void;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    let finished = false;
    const projectProject = mock(async () => {
      await gate;
      finished = true;
    });
    const service = new HarnessProjectionRefreshService(
      {
        findAll: async () => [project],
        findById: async () => project,
      } as never,
      {} as never,
      {} as never,
      {
        resolveForProject: () => ({ harnessRoot: root }),
        resolvePortableForProject: async () => ({
          root,
          migrationState: 'migrated',
        }),
      } as never,
      {} as never,
      { subscribers: [], isInitialized: true } as never,
      createPinoLoggerMock() as never,
      undefined,
      { projectProject } as never,
      { synchronize: async () => ({ conflicts: [] }) } as never,
      {} as never,
    );
    try {
      await writeFile(join(root, 'lilka.json'), '{}');
      const inFlight = service.refresh();
      // Let the refresh reach the blocked projector before shutting down.
      await new Promise((r) => setTimeout(r, 20));
      expect(projectProject).toHaveBeenCalledTimes(1);
      const shutdown = service.beforeApplicationShutdown();
      expect(finished).toBe(false);
      release();
      await shutdown;
      // beforeApplicationShutdown must not resolve until the projection settled.
      expect(finished).toBe(true);
      await inFlight;
    } finally {
      service.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('aborts a refresh scheduled after the DataSource was destroyed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-closed-'));
    const project = {
      id: 'local',
      localFolderPath: root,
      harnessSharingEnabled: true,
      harnessAdoptionStatus: 'adopted',
    };
    const projectProject = mock(async () => undefined);
    const dataSource = { subscribers: [], isInitialized: true };
    const service = new HarnessProjectionRefreshService(
      {
        findAll: async () => [project],
        findById: async () => project,
      } as never,
      {} as never,
      {} as never,
      {
        resolveForProject: () => ({ harnessRoot: root }),
        resolvePortableForProject: async () => ({
          root,
          migrationState: 'migrated',
        }),
      } as never,
      {} as never,
      dataSource as never,
      createPinoLoggerMock() as never,
      undefined,
      { projectProject } as never,
      { synchronize: async () => ({ conflicts: [] }) } as never,
      {} as never,
    );
    try {
      await writeFile(join(root, 'lilka.json'), '{}');
      dataSource.isInitialized = false;
      await service.refresh();
      expect(projectProject).not.toHaveBeenCalled();
    } finally {
      service.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });
});
