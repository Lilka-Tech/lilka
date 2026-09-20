export type PortableReconciliationClassification =
  | 'unchanged'
  | 'local-only-change'
  | 'filesystem-only-change'
  | 'concurrent-change'
  | 'rename'
  | 'delete'
  | 'restore'
  | 'duplicate'
  | 'unavailable'
  | 'unknown';

export interface PortableResourceState {
  kind: string;
  id: string;
  path: string;
  digest: string;
  generation: number;
  dbRevision: string | null;
  executable?: boolean;
}

export interface PortableReconciliationInput {
  base: PortableResourceState | null;
  local: PortableResourceState | null;
  filesystem: PortableResourceState | null;
  tombstoneGeneration?: number | null;
  filesystemAvailable?: boolean;
  duplicate?: boolean;
  knownKind?: boolean;
}

export interface PortableReconciliationDecision {
  classification: PortableReconciliationClassification;
  action: 'none' | 'project-local' | 'import-filesystem' | 'project-rename' | 'project-delete' | 'restore' | 'conflict' | 'reject';
  blocksExecution: boolean;
  reason: string;
}

function equivalent(left: PortableResourceState | null, right: PortableResourceState | null): boolean {
  return left?.digest === right?.digest && left?.generation === right?.generation && left?.path === right?.path;
}

export function reconcilePortableResource(input: PortableReconciliationInput): PortableReconciliationDecision {
  if (input.filesystemAvailable === false)
    return { classification: 'unavailable', action: 'none', blocksExecution: false, reason: 'portable filesystem is unavailable' };
  if (input.duplicate) return { classification: 'duplicate', action: 'reject', blocksExecution: true, reason: 'duplicate stable identity or canonical path' };
  if (input.knownKind === false) return { classification: 'unknown', action: 'none', blocksExecution: false, reason: 'resource kind is not owned by Lilka' };

  const { base, local, filesystem } = input;
  const tombstone = input.tombstoneGeneration ?? null;
  if (tombstone !== null && local && (!base || !equivalent(base, local)))
    return {
      classification: 'concurrent-change',
      action: 'conflict',
      blocksExecution: Boolean(local.executable),
      reason: 'local edit conflicts with shared deletion',
    };
  if (filesystem && tombstone !== null && filesystem.generation <= tombstone)
    return {
      classification: 'delete',
      action: 'project-delete',
      blocksExecution: Boolean(filesystem.executable),
      reason: 'tombstone generation wins over stale file',
    };
  if (filesystem && tombstone !== null && filesystem.generation > tombstone && !local)
    return {
      classification: 'restore',
      action: 'restore',
      blocksExecution: Boolean(filesystem.executable),
      reason: 'newer generation explicitly restores deleted resource',
    };
  if (!base && !local && !filesystem) return { classification: 'unchanged', action: 'none', blocksExecution: false, reason: 'resource does not exist' };
  if (!base && local && !filesystem)
    return { classification: 'local-only-change', action: 'project-local', blocksExecution: false, reason: 'new local resource' };
  if (!base && !local && filesystem)
    return { classification: 'filesystem-only-change', action: 'import-filesystem', blocksExecution: false, reason: 'new filesystem resource' };
  if (!base && local && filesystem) {
    if (equivalent(local, filesystem))
      return { classification: 'unchanged', action: 'none', blocksExecution: false, reason: 'identical resource created on both sides' };
    return {
      classification: 'concurrent-change',
      action: 'conflict',
      blocksExecution: Boolean(local.executable || filesystem.executable),
      reason: 'different resource created on both sides',
    };
  }
  if (base && !local && !filesystem) return { classification: 'delete', action: 'none', blocksExecution: false, reason: 'resource was deleted on both sides' };
  if (base && !local && filesystem) {
    if (equivalent(base, filesystem))
      return { classification: 'delete', action: 'project-delete', blocksExecution: Boolean(filesystem.executable), reason: 'resource was deleted locally' };
    return {
      classification: 'concurrent-change',
      action: 'conflict',
      blocksExecution: Boolean(filesystem.executable),
      reason: 'local deletion conflicts with filesystem edit',
    };
  }
  if (base && local && !filesystem) {
    if (equivalent(base, local))
      return { classification: 'delete', action: 'project-delete', blocksExecution: Boolean(local.executable), reason: 'resource was deleted from filesystem' };
    return {
      classification: 'concurrent-change',
      action: 'conflict',
      blocksExecution: Boolean(local.executable),
      reason: 'filesystem deletion conflicts with local edit',
    };
  }
  if (!base || !local || !filesystem) throw new Error('unreachable reconciliation state');
  if (equivalent(local, filesystem)) return { classification: 'unchanged', action: 'none', blocksExecution: false, reason: 'both sides match' };
  const localChanged = !equivalent(base, local);
  const filesystemChanged = !equivalent(base, filesystem);
  if (localChanged && !filesystemChanged)
    return { classification: 'local-only-change', action: 'project-local', blocksExecution: false, reason: 'only database state changed' };
  if (!localChanged && filesystemChanged) {
    const rename = base.digest === filesystem.digest && base.generation === filesystem.generation && base.path !== filesystem.path;
    return rename
      ? { classification: 'rename', action: 'project-rename', blocksExecution: false, reason: 'filesystem path changed without content change' }
      : { classification: 'filesystem-only-change', action: 'import-filesystem', blocksExecution: false, reason: 'only filesystem state changed' };
  }
  return {
    classification: 'concurrent-change',
    action: 'conflict',
    blocksExecution: Boolean(local.executable || filesystem.executable),
    reason: 'database and filesystem changed since checkpoint',
  };
}

export class PortableProjectionCheckpoint {
  private readonly writes = new Map<string, string>();

  record(path: string, digest: string): void {
    this.writes.set(path, digest);
  }

  consumeIfOwnWrite(path: string, digest: string): boolean {
    if (this.writes.get(path) !== digest) return false;
    this.writes.delete(path);
    return true;
  }
}

export interface PortableReconciliationConflict {
  identity: string;
  local: PortableResourceState | null;
  filesystem: PortableResourceState | null;
  blocksExecution: boolean;
  reason: string;
}

export interface PortableReconciliationAdapter {
  projectLocal(state: PortableResourceState): Promise<void>;
  importFilesystem(state: PortableResourceState): Promise<void>;
  delete(identity: string): Promise<void>;
  rename(state: PortableResourceState): Promise<void>;
  restore(state: PortableResourceState): Promise<void>;
}

/**
 * Applies only unambiguous one-sided decisions. Conflicting candidates are
 * returned intact so a UI can review them; replaying an already reconciled
 * input produces `unchanged` and no adapter writes.
 */
export class PortableReconciliationEngine {
  async reconcile(
    entries: Array<{ identity: string; input: PortableReconciliationInput }>,
    adapter: PortableReconciliationAdapter,
  ): Promise<{ applied: string[]; conflicts: PortableReconciliationConflict[]; decisions: Record<string, PortableReconciliationDecision> }> {
    const applied: string[] = [];
    const conflicts: PortableReconciliationConflict[] = [];
    const decisions: Record<string, PortableReconciliationDecision> = {};
    for (const entry of entries) {
      const decision = reconcilePortableResource(entry.input);
      decisions[entry.identity] = decision;
      if (decision.action === 'conflict' || decision.action === 'reject') {
        conflicts.push({
          identity: entry.identity,
          local: entry.input.local,
          filesystem: entry.input.filesystem,
          blocksExecution: decision.blocksExecution,
          reason: decision.reason,
        });
        continue;
      }
      if (decision.action === 'project-local' && entry.input.local) await adapter.projectLocal(entry.input.local);
      else if (decision.action === 'import-filesystem' && entry.input.filesystem) await adapter.importFilesystem(entry.input.filesystem);
      else if (decision.action === 'project-delete') await adapter.delete(entry.identity);
      else if (decision.action === 'project-rename' && entry.input.filesystem) await adapter.rename(entry.input.filesystem);
      else if (decision.action === 'restore' && entry.input.filesystem) await adapter.restore(entry.input.filesystem);
      else continue;
      applied.push(entry.identity);
    }
    return { applied, conflicts, decisions };
  }
}
