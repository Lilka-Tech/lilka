import { describe, expect, it, mock, setSystemTime } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ConversationRepositoryAdapter } from '@/server/lilka/conversations/outbound/adapters/conversation.repository.adapter';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { createLilkaSqliteDataSource } from '../../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

type Mocks = {
  projects?: unknown;
  snapshots?: unknown;
  location?: unknown;
  dataSource?: unknown;
  history?: unknown;
  configurationProjection?: unknown;
  configurationImport?: unknown;
  applySnapshot?: unknown;
  historyImport?: unknown;
};

function service(mocks: Mocks = {}) {
  return new HarnessProjectionRefreshService(
    (mocks.projects ?? {}) as never,
    (mocks.snapshots ?? { execute: async () => ({}) }) as never,
    (mocks.location ?? {}) as never,
    (mocks.dataSource ?? { subscribers: [] }) as never,
    createPinoLoggerMock() as never,
    mocks.history as never,
    mocks.configurationProjection as never,
    mocks.configurationImport as never,
    mocks.applySnapshot as never,
    mocks.historyImport as never,
  );
}

describe('HarnessProjectionRefreshService', () => {
  it('does not queue another refresh when a poll overlaps an in-flight refresh', async () => {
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
    const refresh = service({ projects: { findAll } });
    const first = refresh.refresh();
    await started;
    await refresh.refresh();
    expect((refresh as unknown as { rerun: boolean }).rerun).toBe(false);
    release();
    await first;
    expect(findAll).toHaveBeenCalledTimes(1);
    refresh.onApplicationShutdown();
  });

  it('reports sync failures for the affected project/root until a complete refresh succeeds', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-history-error-'));
    const project = { id: 'local', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const location = { root, mode: 'workspace', migrationState: 'migrated' };
    const configuration = { inspect: async () => [] };
    const sync = new PortableSyncStateService({ resolveForProject: async () => location } as never, configuration as never);
    let historyError: Error | null = new Error('Portable history read error');
    const refresh = service({
      projects: { findAll: async () => [project], findById: async () => project },
      location: { resolvePortableForProject: async () => location },
      history: {
        projectProject: async () => {
          if (historyError) throw historyError;
        },
      },
      configurationProjection: { project: async () => undefined },
    });
    Object.assign(refresh, { portableSyncState: sync });
    try {
      await writeFile(join(root, 'agents.md'), '# Test\n');
      await refresh.refresh();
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
      await writeFile(join(root, 'agents.md'), '# Resolved\n');
      await refresh.refresh();
      expect((await sync.inspect(project, true)).error).toBeNull();
      expect((await sync.inspect(project, true)).conflicts).toBe(0);
    } finally {
      refresh.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each(['filesystem', 'local'])('retries a real %s change immediately after maximum backoff while ignoring unchanged self-invalidations', async (change) => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-backoff-'));
    const db = await createLilkaSqliteDataSource().initialize();
    const project = { id: 'local', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const conversations = new ConversationRepositoryAdapter(db.getRepository(ConversationEntity), createPinoLoggerMock());
    const conversation = await conversations.createConversation({
      title: 'Initial title',
      kind: ConversationKind.AGENT,
      projectId: project.id as never,
    });
    let attempts = 0;
    const projectProject = mock(async () => {
      await writeFile(join(root, 'agents.md'), `# Projection attempt ${++attempts}`);
      await conversations.updateConversation(conversation.id, { updatedAt: new Date() });
      const local = await conversations.findConversationById(conversation.id);
      const shared = await readFile(join(root, 'skills', 'watched.md'), 'utf8');
      if (local.title !== 'Reviewed title' && !shared.includes('Reviewed')) throw new Error('Simulated failure');
    });
    const refresh = service({
      projects: { findAll: async () => [project], findById: async () => project },
      location: { resolvePortableForProject: async () => ({ root, migrationState: 'migrated' }) },
      dataSource: db,
      history: { projectProject },
      configurationProjection: { project: async () => undefined },
    });
    try {
      await mkdir(join(root, 'skills'), { recursive: true });
      await writeFile(join(root, 'skills', 'watched.md'), '# Initial\n');
      let time = new Date('2030-01-01T00:00:00.000Z').getTime();
      setSystemTime(time);
      refresh.onApplicationBootstrap();
      await refresh.refresh();
      for (const delay of [5_000, 10_000, 20_000, 40_000, 80_000, 160_000]) {
        time += delay;
        setSystemTime(time);
        await refresh.refresh();
      }
      expect(projectProject).toHaveBeenCalledTimes(7);
      refresh.invalidate(project.id);
      await refresh.refresh();
      await refresh.refresh(new Set([project.id]));
      expect(projectProject).toHaveBeenCalledTimes(7);
      if (change === 'filesystem') await writeFile(join(root, 'skills', 'watched.md'), '# Reviewed\n');
      else await conversations.updateConversation(conversation.id, { title: 'Reviewed title' });
      await refresh.refresh();
      expect(projectProject).toHaveBeenCalledTimes(8);
      expect(Date.now()).toBe(time);
    } finally {
      refresh.onApplicationShutdown();
      setSystemTime();
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('skips unchanged polling but processes wildcard local invalidations', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-wildcard-'));
    const project = { id: 'local', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const projectProject = mock(async () => undefined);
    const refresh = service({
      projects: { findAll: async () => [project], findById: async () => project },
      location: { resolvePortableForProject: async () => ({ root, migrationState: 'migrated' }) },
      history: { projectProject },
      configurationProjection: { project: async () => undefined },
    });
    const state = new LocalBootstrapState();
    Object.assign(refresh, { bootstrapState: state });
    try {
      await refresh.refresh();
      expect(projectProject).not.toHaveBeenCalled();
      state.markComplete();
      await refresh.refresh();
      await refresh.refresh();
      expect(projectProject).toHaveBeenCalledTimes(1);
      (refresh as any).dirtyProjects.add('*');
      await (refresh as any).refreshDirty();
      expect(projectProject).toHaveBeenCalledTimes(2);
    } finally {
      refresh.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('hydrates from .agents when disk changes and writes to .agents when only local SQLite changes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-file-first-'));
    const project = { id: 'local', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const buildSnapshotFromDisk = mock(async () => ({ snapshot: {}, imports: [], removedResources: [] }));
    const applyExecute = mock(async () => undefined);
    const importProject = mock(async () => ({ conversations: 0, tasks: 0, records: 0 }));
    const projectConfig = mock(async () => undefined);
    const projectHistory = mock(async () => ({ conversations: 0, tasks: 0, records: 0 }));
    const refresh = service({
      projects: { findAll: async () => [project], findById: async () => project },
      location: { resolvePortableForProject: async () => ({ root, migrationState: 'migrated' }) },
      history: { projectProject: projectHistory },
      configurationProjection: { project: projectConfig },
      configurationImport: { buildSnapshotFromDisk },
      applySnapshot: { execute: applyExecute },
      historyImport: { importProject },
    });
    try {
      await writeFile(join(root, 'agents.md'), '# First\n');
      // First pass sees new disk fingerprint -> hydrates from .agents (source of truth).
      await refresh.refresh();
      expect(buildSnapshotFromDisk).toHaveBeenCalledTimes(1);
      expect(importProject).toHaveBeenCalledTimes(1);
      expect(projectConfig).not.toHaveBeenCalled();

      // Local UI edit with unchanged disk -> projects to .agents.
      await refresh.refresh(new Set([project.id]), true);
      expect(projectConfig).toHaveBeenCalledTimes(1);
      expect(projectHistory).toHaveBeenCalledTimes(1);

      // External edit on disk -> .agents wins again.
      await writeFile(join(root, 'agents.md'), '# ExternalEdit\n');
      await refresh.refresh();
      expect(buildSnapshotFromDisk).toHaveBeenCalledTimes(2);
      expect(importProject).toHaveBeenCalledTimes(2);
    } finally {
      refresh.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('invalidates only the owning project for a conversation message', async () => {
    const refresh = service();
    const capture = (tableName: string, entity: Record<string, unknown>) =>
      (refresh as unknown as { captureMutation(event: unknown): void }).captureMutation({
        metadata: { tableName },
        entity,
        manager: { getRepository: () => ({ findOne: async () => ({ projectId: 'project-message' }) }) },
      });
    capture('tools', { projectId: 'project-tool' });
    capture('agent_entity', { originProjectId: 'project-agent' });
    capture('memory_entry_entity', { scopeType: 'project', scopeId: 'project-memory' });
    capture('message_entity', { conversationId: 'conversation-1' });
    await Promise.resolve();
    expect([...(refresh as unknown as { dirtyProjects: Set<string> }).dirtyProjects]).toEqual(['project-tool', 'project-agent', 'project-message']);
    refresh.onApplicationShutdown();
  });

  it('does not schedule another refresh for writes imported by the projection itself', () => {
    const refresh = service();
    const internal = refresh as unknown as {
      projectionContext: { run<T>(value: boolean, callback: () => T): T };
      captureMutation(event: unknown): void;
      dirtyProjects: Set<string>;
    };
    internal.projectionContext.run(true, () =>
      internal.captureMutation({ metadata: { tableName: 'agent_entity' }, entity: { projectId: 'imported-project' } }),
    );
    expect([...internal.dirtyProjects]).toEqual([]);
    refresh.onApplicationShutdown();
  });

  it('invalidates workspace state and permissions, but never private memory or secrets', () => {
    const refresh = service();
    const invalidate = mock();
    refresh.invalidate = invalidate;
    const capture = (tableName: string, entity: Record<string, unknown>) => (refresh as any).captureMutation({ metadata: { tableName }, entity });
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
    const project = { id: 'local', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    let release!: () => void;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    let finished = false;
    const projectProject = mock(async () => {
      await gate;
      finished = true;
    });
    const refresh = service({
      projects: { findAll: async () => [project], findById: async () => project },
      location: { resolvePortableForProject: async () => ({ root, migrationState: 'migrated' }) },
      dataSource: { subscribers: [], isInitialized: true },
      history: { projectProject },
      configurationProjection: { project: async () => undefined },
    });
    try {
      await writeFile(join(root, 'config.yaml'), 'schema: 1\nproject:\n  name: Drain\nsubprojects: []\n');
      const inFlight = refresh.refresh();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(projectProject).toHaveBeenCalledTimes(1);
      const shutdown = refresh.beforeApplicationShutdown();
      expect(finished).toBe(false);
      release();
      await shutdown;
      expect(finished).toBe(true);
      await inFlight;
    } finally {
      refresh.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('aborts a refresh scheduled after the DataSource was destroyed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-refresh-closed-'));
    const project = { id: 'local', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const projectProject = mock(async () => undefined);
    const dataSource = { subscribers: [], isInitialized: true };
    const refresh = service({
      projects: { findAll: async () => [project], findById: async () => project },
      location: { resolvePortableForProject: async () => ({ root, migrationState: 'migrated' }) },
      dataSource,
      history: { projectProject },
      configurationProjection: { project: async () => undefined },
    });
    try {
      await writeFile(join(root, 'config.yaml'), 'schema: 1\nproject:\n  name: Closed\nsubprojects: []\n');
      dataSource.isInitialized = false;
      await refresh.refresh();
      expect(projectProject).not.toHaveBeenCalled();
    } finally {
      refresh.onApplicationShutdown();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps failure backoff intact across wildcard mutations and scopes project/comment/task mutations without wildcard storms', async () => {
    const failingRoot = await mkdtemp(join(tmpdir(), 'lilka-refresh-failing-'));
    const healthyRoot = await mkdtemp(join(tmpdir(), 'lilka-refresh-healthy-'));
    const failingProject = { id: 'failing', localFolderPath: failingRoot, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const healthyProject = { id: 'healthy', localFolderPath: healthyRoot, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
    const failingCalls = mock(async () => {
      throw new Error('Simulated conflict');
    });
    const healthyCalls = mock(async () => undefined);
    const refresh = service({
      projects: {
        findAll: async () => [failingProject, healthyProject],
        findById: async (id: string) => (id === 'failing' ? failingProject : healthyProject),
      },
      location: {
        resolvePortableForProject: async (project: { id: string }) => ({
          root: project.id === 'failing' ? failingRoot : healthyRoot,
          migrationState: 'migrated',
        }),
      },
      history: {
        projectProject: async (_root: string, projectId: string) => (projectId === 'failing' ? failingCalls() : healthyCalls()),
      },
      configurationProjection: { project: async () => undefined },
    });
    try {
      await writeFile(join(failingRoot, 'agents.md'), '# Failing\n');
      await writeFile(join(healthyRoot, 'agents.md'), '# Healthy\n');
      let time = new Date('2030-02-01T00:00:00.000Z').getTime();
      setSystemTime(time);

      // Initial refresh: failing fails (5s backoff), healthy succeeds once and records fingerprint.
      await refresh.refresh();
      expect(failingCalls).toHaveBeenCalledTimes(1);
      expect(healthyCalls).toHaveBeenCalledTimes(1);

      const capture = (event: Record<string, unknown>) => (refresh as unknown as { captureMutation(event: unknown): void }).captureMutation(event);

      // Live task heartbeat, partial stepExecutions update, persistedAt-only message update, and task-scoped messages must NOT queue any invalidation.
      capture({
        metadata: { tableName: 'task_entity' },
        entity: { status: 'running', executionHeartbeatAt: new Date() },
        databaseEntity: { id: 't1', projectId: 'healthy', status: 'running' },
        updatedColumns: [{ propertyName: 'executionHeartbeatAt' }],
      });
      capture({
        metadata: { tableName: 'task_entity' },
        entity: { stepExecutions: [], updatedAt: new Date() },
      });
      capture({
        metadata: { tableName: 'message_entity' },
        entity: { persistedAt: new Date() },
      });
      capture({
        metadata: { tableName: 'message_entity' },
        entity: { taskId: 't1', conversationId: null },
      });
      expect([...(refresh as unknown as { dirtyProjects: Set<string> }).dirtyProjects]).toEqual([]);

      // project_entity and task_comment_entity resolve to their owning project instead of '*'.
      capture({ metadata: { tableName: 'project_entity' }, entity: { id: 'healthy' } });
      capture({
        metadata: { tableName: 'task_comment_entity' },
        entity: { taskId: 't1' },
        manager: { getRepository: () => ({ findOne: async () => ({ id: 't1', projectId: 'healthy' }) }) },
      });
      await Promise.resolve();
      expect([...(refresh as unknown as { dirtyProjects: Set<string> }).dirtyProjects]).toEqual(['healthy']);
      (refresh as unknown as { dirtyProjects: Set<string> }).dirtyProjects.clear();

      // A wildcard mutation must NOT reset the failing project's backoff window.
      capture({ metadata: { tableName: 'model_entity' }, entity: { id: 'm1' } });
      time += 1_000;
      setSystemTime(time);
      await (refresh as unknown as { refreshDirty(): Promise<void> }).refreshDirty();
      expect(failingCalls).toHaveBeenCalledTimes(1);

      // Advancing past 5s backoff retries ONLY the failing project, NOT the unchanged healthy project.
      healthyCalls.mockClear();
      time += 5_000;
      setSystemTime(time);
      await refresh.refresh();
      expect(failingCalls).toHaveBeenCalledTimes(2);
      expect(healthyCalls).toHaveBeenCalledTimes(0);
    } finally {
      refresh.onApplicationShutdown();
      setSystemTime();
      await rm(failingRoot, { recursive: true, force: true });
      await rm(healthyRoot, { recursive: true, force: true });
    }
  });
});
