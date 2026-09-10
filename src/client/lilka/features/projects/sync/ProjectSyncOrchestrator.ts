import { t as uiText } from '@/client/lilka/i18n';
import { apiTrpcClient, trpcClient } from '@/client/lilka/service';
import type { ProjectSyncStateResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { applyConflictResolutions, mergeProjectSnapshots, type SnapshotSectionConflict } from './mergeProjectSnapshots';
import { projectSyncDirtyTracker } from './ProjectSyncDirtyTracker';

const PUSH_DEBOUNCE_MS = 2_000;
const PULL_INTERVAL_MS = 60_000;

export type ProjectSyncPhase = 'idle' | 'pushing' | 'pulling' | 'conflict' | 'error';

export type PendingMergeContext = {
  localSnapshot: ProjectSnapshot;
  remoteSnapshot: ProjectSnapshot;
  mergedSnapshot: ProjectSnapshot;
  conflicts: SnapshotSectionConflict[];
  remoteVersion: number;
};

export type ProjectSyncRuntimeState = {
  projectId: string;
  phase: ProjectSyncPhase;
  isDirty: boolean;
  lastError: string | null;
  conflicts: SnapshotSectionConflict[];
  pendingMerge: PendingMergeContext | null;
  lastSyncedAt: string | null;
};

type SyncListener = (state: ProjectSyncRuntimeState) => void;

type PushResult =
  | { status: 'ok' }
  | { status: 'conflict'; conflicts: SnapshotSectionConflict[]; pendingMerge: PendingMergeContext }
  | { status: 'skipped' }
  | { status: 'error'; message: string };

function defaultState(projectId: string): ProjectSyncRuntimeState {
  return {
    projectId,
    phase: 'idle',
    isDirty: projectSyncDirtyTracker.isDirty(projectId),
    lastError: null,
    conflicts: [],
    pendingMerge: null,
    lastSyncedAt: null,
  };
}

function toSnapshot(value: unknown): ProjectSnapshot {
  return value as ProjectSnapshot;
}

class ProjectSyncOrchestrator {
  private states = new Map<string, ProjectSyncRuntimeState>();
  private listeners = new Set<SyncListener>();
  private pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pullIntervals = new Map<string, ReturnType<typeof setInterval>>();
  private pushing = new Set<string>();
  private activeProjectRefs = new Map<string, number>();

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(projectId: string): ProjectSyncRuntimeState {
    return this.states.get(projectId) ?? defaultState(projectId);
  }

  start(projectId: string): void {
    if (!projectId) return;

    const refs = this.activeProjectRefs.get(projectId) ?? 0;
    this.activeProjectRefs.set(projectId, refs + 1);
    if (refs > 0) return;

    if (!this.states.has(projectId)) {
      this.states.set(projectId, defaultState(projectId));
    }

    if (!this.pullIntervals.has(projectId)) {
      const interval = setInterval(() => {
        void this.pull(projectId);
      }, PULL_INTERVAL_MS);
      this.pullIntervals.set(projectId, interval);
    }

    void this.pull(projectId);

    void this.syncPendingPushFlag(projectId);

    if (projectSyncDirtyTracker.isDirty(projectId)) {
      this.schedulePush(projectId);
    }
  }

  stop(projectId: string): void {
    const refs = this.activeProjectRefs.get(projectId) ?? 0;
    if (refs <= 1) {
      this.activeProjectRefs.delete(projectId);
    } else {
      this.activeProjectRefs.set(projectId, refs - 1);
      return;
    }

    const timer = this.pushTimers.get(projectId);
    if (timer) {
      clearTimeout(timer);
      this.pushTimers.delete(projectId);
    }

    const interval = this.pullIntervals.get(projectId);
    if (interval) {
      clearInterval(interval);
      this.pullIntervals.delete(projectId);
    }
  }

  markDirtyAndSchedule(projectId: string): void {
    if (!projectId) return;
    projectSyncDirtyTracker.markDirty(projectId);
    this.patchState(projectId, { isDirty: true });
    this.schedulePush(projectId);
  }

  schedulePush(projectId: string): void {
    const existing = this.pushTimers.get(projectId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.pushTimers.delete(projectId);
      void this.push(projectId);
    }, PUSH_DEBOUNCE_MS);

    this.pushTimers.set(projectId, timer);
  }

  async push(projectId: string, options?: { snapshot?: ProjectSnapshot; version?: number }): Promise<PushResult> {
    if (!projectId || this.pushing.has(projectId)) {
      return { status: 'skipped' };
    }

    let syncState: ProjectSyncStateResponse;
    try {
      syncState = await trpcClient.projectRouter.getProjectSyncState.query({ projectId });
    } catch (error) {
      const message = error instanceof Error ? error.message : uiText('projects.could.not.read.sync.status.151e44');
      this.patchState(projectId, { phase: 'error', lastError: message });
      return { status: 'error', message };
    }

    if (!syncState.syncEnabled || !syncState.remoteId) {
      projectSyncDirtyTracker.clearDirty(projectId);
      this.patchState(projectId, { isDirty: false, phase: 'idle' });
      return { status: 'skipped' };
    }

    this.pushing.add(projectId);
    this.patchState(projectId, { phase: 'pushing', lastError: null });

    try {
      const localSnapshot = options?.snapshot ?? (await trpcClient.projectRouter.buildProjectSnapshot.query({ projectId }));
      const version = options?.version ?? syncState.remoteVersion;
      const outgoingSnapshot: ProjectSnapshot = {
        ...localSnapshot,
        meta: {
          ...localSnapshot.meta,
          remoteVersion: version,
        },
      };

      const result = await apiTrpcClient.projectRouter.syncProject.mutate({
        id: syncState.remoteId,
        version,
        snapshot: outgoingSnapshot,
      });

      if (result.status === 'ok') {
        await trpcClient.projectRouter.linkProjectToRemote.mutate({
          projectId,
          remoteId: syncState.remoteId,
          remoteVersion: result.version,
        });
        projectSyncDirtyTracker.clearDirty(projectId);
        this.patchState(projectId, {
          phase: 'idle',
          isDirty: false,
          conflicts: [],
          pendingMerge: null,
          lastSyncedAt: new Date().toISOString(),
        });
        return { status: 'ok' };
      }

      const remoteSnapshot = toSnapshot(result.snapshot);
      const mergeResult = mergeProjectSnapshots(outgoingSnapshot, remoteSnapshot);

      if (mergeResult.conflicts.length === 0) {
        const mergedSnapshot: ProjectSnapshot = {
          ...mergeResult.merged,
          meta: {
            ...mergeResult.merged.meta,
            remoteVersion: result.version,
          },
        };
        await trpcClient.projectRouter.applyProjectSnapshot.mutate({
          projectId,
          snapshot: mergedSnapshot,
        });
        return this.push(projectId, {
          snapshot: mergeResult.merged,
          version: result.version,
        });
      }

      const pendingMerge: PendingMergeContext = {
        localSnapshot: outgoingSnapshot,
        remoteSnapshot,
        mergedSnapshot: mergeResult.merged,
        conflicts: mergeResult.conflicts,
        remoteVersion: result.version,
      };

      this.patchState(projectId, {
        phase: 'conflict',
        conflicts: mergeResult.conflicts,
        pendingMerge,
      });

      return { status: 'conflict', conflicts: mergeResult.conflicts, pendingMerge };
    } catch (error) {
      const message = error instanceof Error ? error.message : uiText('projects.failed.to.push.changes.9cf34b');
      this.patchState(projectId, { phase: 'error', lastError: message });
      return { status: 'error', message };
    } finally {
      this.pushing.delete(projectId);
    }
  }

  async resolveConflicts(projectId: string, resolutions: Record<string, 'local' | 'remote'>): Promise<PushResult> {
    const state = this.getState(projectId);
    const pending = state.pendingMerge;
    if (!pending) {
      return { status: 'skipped' };
    }

    const resolvedSnapshot = applyConflictResolutions(pending.localSnapshot, pending.remoteSnapshot, pending.conflicts, resolutions);
    this.patchState(projectId, { conflicts: [], pendingMerge: null, phase: 'pushing' });
    await trpcClient.projectRouter.applyProjectSnapshot.mutate({
      projectId,
      snapshot: {
        ...resolvedSnapshot,
        meta: {
          ...resolvedSnapshot.meta,
          remoteVersion: pending.remoteVersion,
        },
      },
    });
    return this.push(projectId, { snapshot: resolvedSnapshot, version: pending.remoteVersion });
  }

  async pull(projectId: string): Promise<void> {
    if (!projectId) return;

    let syncState: ProjectSyncStateResponse;
    try {
      syncState = await trpcClient.projectRouter.getProjectSyncState.query({ projectId });
    } catch {
      return;
    }

    if (!syncState.syncEnabled || !syncState.remoteId) return;

    await this.syncPendingPushFlag(projectId);

    this.patchState(projectId, { phase: 'pulling', lastError: null });

    try {
      const remote = await apiTrpcClient.projectRouter.queryProjectById.query(syncState.remoteId);
      if (remote.version <= syncState.remoteVersion) {
        this.patchState(projectId, { phase: 'idle' });
        return;
      }

      const snapshot = toSnapshot(remote.snapshot);
      await trpcClient.projectRouter.applyProjectSnapshot.mutate({
        projectId,
        snapshot: {
          ...snapshot,
          meta: {
            ...snapshot.meta,
            remoteVersion: remote.version,
          },
        },
      });

      await trpcClient.projectRouter.linkProjectToRemote.mutate({
        projectId,
        remoteId: syncState.remoteId,
        remoteVersion: remote.version,
      });

      this.patchState(projectId, {
        phase: 'idle',
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : uiText('projects.failed.to.fetch.remote.changes.b49d7d');
      this.patchState(projectId, { phase: 'error', lastError: message });
    }
  }

  /** Publishes the v0 project package and returns the invite secret exactly once. */
  async enableSharing(projectId: string): Promise<{ remoteId: string; inviteToken: string }> {
    const project = await trpcClient.projectRouter.queryProjectById.query({ id: projectId });
    if (!project) {
      throw new Error(uiText('projects.local.project.not.found.219a47'));
    }

    const localSnapshot = await trpcClient.projectRouter.buildProjectSnapshot.query({ projectId });
    const snapshot: ProjectSnapshot = {
      ...localSnapshot,
      meta: {
        ...localSnapshot.meta,
        visibility: ProjectVisibility.SHARED,
      },
    };

    const remote = await apiTrpcClient.projectRouter.createProject.mutate({
      name: project.name,
      emoji: project.emoji ?? null,
      description: project.description ?? null,
      visibility: 'shared',
      snapshot,
    });
    // Persist the remote link first. If invite creation fails, the owner can retry from Harness instead of leaving an unreachable remote project.
    await trpcClient.projectRouter.linkProjectToRemote.mutate({
      projectId,
      remoteId: remote.id,
      remoteVersion: remote.version,
    });
    const invite = await apiTrpcClient.projectRouter.createProjectInvite.mutate(remote.id);

    projectSyncDirtyTracker.clearDirty(projectId);
    this.patchState(projectId, {
      isDirty: false,
      phase: 'idle',
      lastSyncedAt: new Date().toISOString(),
    });

    return { remoteId: remote.id, inviteToken: invite.token };
  }

  async joinByInvite(token: string) {
    const remote = await apiTrpcClient.projectRouter.joinByInvite.mutate({ token });
    await this.importRemoteProjectsFromApi([remote]);
    return remote;
  }

  async importRemoteProjects(): Promise<void> {
    const remotes = await apiTrpcClient.projectRouter.listMyProjects.query();
    await this.importRemoteProjectsFromApi(remotes);
  }

  private async importRemoteProjectsFromApi(
    remotes: Array<{
      id: string;
      name: string;
      emoji: string | null;
      description: string | null;
      visibility: string;
      ownerId: string;
      version: number;
      snapshot: Record<string, unknown>;
    }>,
  ): Promise<void> {
    if (remotes.length === 0) return;

    await trpcClient.projectRouter.importRemoteProjects.mutate(
      remotes.map((remote) => ({
        id: remote.id,
        name: remote.name,
        emoji: remote.emoji,
        description: remote.description,
        visibility: remote.visibility as ProjectVisibility,
        ownerId: remote.ownerId,
        inviteCode: null,
        version: remote.version,
        snapshot: toSnapshot(remote.snapshot),
      })),
    );
  }

  private async syncPendingPushFlag(projectId: string): Promise<void> {
    try {
      const syncState = await trpcClient.projectRouter.getProjectSyncState.query({ projectId });
      if (syncState.pendingSyncPush) {
        projectSyncDirtyTracker.markDirty(projectId);
        this.patchState(projectId, { isDirty: true });
        this.schedulePush(projectId);
      }
    } catch {
      // ignore sync state read failures during background polling
    }
  }

  private patchState(projectId: string, patch: Partial<ProjectSyncRuntimeState>): void {
    const current = this.getState(projectId);
    const next = { ...current, ...patch, projectId };
    this.states.set(projectId, next);
    for (const listener of this.listeners) {
      listener(next);
    }
  }
}

export const projectSyncOrchestrator = new ProjectSyncOrchestrator();
