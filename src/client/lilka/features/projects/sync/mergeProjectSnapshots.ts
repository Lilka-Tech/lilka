import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { PROJECT_SNAPSHOT_VERSION } from '@/server/shared/schemas/project-snapshot.schema';

export type ProjectSnapshotSection = 'meta' | 'harness' | 'memories' | 'conversations';

export type SnapshotSectionConflict = {
  section: ProjectSnapshotSection;
  key: string;
  label: string;
  localValue: unknown;
  remoteValue: unknown;
};

export type MergeProjectSnapshotsResult = {
  merged: ProjectSnapshot;
  conflicts: SnapshotSectionConflict[];
};

type HarnessEntity = ProjectSnapshot['harness']['agents'][number];

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

function pickNewer<T extends { updatedAt: string }>(local: T, remote: T): T {
  const localTime = new Date(local.updatedAt).getTime();
  const remoteTime = new Date(remote.updatedAt).getTime();
  return remoteTime >= localTime ? remote : local;
}

function pickNewerMessage(
  local: ProjectSnapshot['conversations']['items'][number]['messages'][number],
  remote: ProjectSnapshot['conversations']['items'][number]['messages'][number],
) {
  const localTime = new Date(local.createdAt).getTime();
  const remoteTime = new Date(remote.createdAt).getTime();
  return remoteTime >= localTime ? remote : local;
}

function mergeHarnessEntities(localItems: HarnessEntity[], remoteItems: HarnessEntity[], entityLabel: string, conflicts: SnapshotSectionConflict[]) {
  const byRef = new Map<string, HarnessEntity>();

  for (const item of remoteItems) {
    byRef.set(item.ref, item);
  }

  for (const localItem of localItems) {
    const remoteItem = byRef.get(localItem.ref);
    if (!remoteItem) {
      byRef.set(localItem.ref, localItem);
      continue;
    }

    const sameContent =
      localItem.name === remoteItem.name && localItem.description === remoteItem.description && (localItem.icon ?? null) === (remoteItem.icon ?? null) && (localItem.image ?? null) === (remoteItem.image ?? null);

    if (!sameContent) {
      conflicts.push({
        section: 'harness',
        key: `${entityLabel}:${localItem.ref}`,
        label: `${entityLabel} ${localItem.name}`,
        localValue: localItem,
        remoteValue: remoteItem,
      });
    }

    byRef.set(localItem.ref, remoteItem);
  }

  return [...byRef.values()];
}

function mergeMeta(local: ProjectSnapshot, remote: ProjectSnapshot, conflicts: SnapshotSectionConflict[]): ProjectSnapshot['meta'] {
  const fields: Array<{ key: keyof ProjectSnapshot['meta']; label: string }> = [
    { key: 'name', label: 'Nome' },
    { key: 'icon', label: 'Icon' },
    { key: 'image', label: 'Image' },
    { key: 'description', label: 'Descrição' },
    { key: 'visibility', label: 'Visibilidade' },
  ];

  const merged = { ...remote.meta };

  for (const field of fields) {
    const localValue = local.meta[field.key];
    const remoteValue = remote.meta[field.key];
    if (stableJson(localValue) === stableJson(remoteValue)) continue;

    conflicts.push({
      section: 'meta',
      key: field.key,
      label: field.label,
      localValue,
      remoteValue,
    });
  }

  merged.linkedAgentRefs = [...new Set([...local.meta.linkedAgentRefs, ...remote.meta.linkedAgentRefs])];
  merged.linkedAgencyRefs = [...new Set([...local.meta.linkedAgencyRefs, ...remote.meta.linkedAgencyRefs])];
  merged.remoteVersion = Math.max(local.meta.remoteVersion ?? 0, remote.meta.remoteVersion ?? 0);

  return merged;
}

function mergeMemories(local: ProjectSnapshot, remote: ProjectSnapshot): ProjectSnapshot['memories'] {
  const byRef = new Map<string, ProjectSnapshot['memories']['entries'][number]>();

  for (const entry of remote.memories.entries) {
    byRef.set(entry.ref, entry);
  }

  for (const entry of local.memories.entries) {
    const existing = byRef.get(entry.ref);
    byRef.set(entry.ref, existing ? pickNewer(entry, existing) : entry);
  }

  const localScope = local.memories.scopeSetting;
  const remoteScope = remote.memories.scopeSetting;
  const scopeSetting = !localScope ? remoteScope : !remoteScope ? localScope : remoteScope;

  return { entries: [...byRef.values()], scopeSetting };
}

function mergeConversations(local: ProjectSnapshot, remote: ProjectSnapshot): ProjectSnapshot['conversations'] {
  const byRef = new Map<string, ProjectSnapshot['conversations']['items'][number]>();

  for (const item of remote.conversations.items) {
    byRef.set(item.ref, item);
  }

  for (const localItem of local.conversations.items) {
    const remoteItem = byRef.get(localItem.ref);
    if (!remoteItem) {
      byRef.set(localItem.ref, localItem);
      continue;
    }

    const mergedConversation = pickNewer(localItem, remoteItem);
    const messagesByRef = new Map<string, ProjectSnapshot['conversations']['items'][number]['messages'][number]>();

    for (const message of remoteItem.messages) {
      messagesByRef.set(message.ref, message);
    }
    for (const message of localItem.messages) {
      const existing = messagesByRef.get(message.ref);
      messagesByRef.set(message.ref, existing ? pickNewerMessage(message, existing) : message);
    }

    byRef.set(localItem.ref, {
      ...mergedConversation,
      messages: [...messagesByRef.values()].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    });
  }

  return { items: [...byRef.values()] };
}

export function mergeProjectSnapshots(local: ProjectSnapshot, remote: ProjectSnapshot): MergeProjectSnapshotsResult {
  const conflicts: SnapshotSectionConflict[] = [];

  const merged = {
    schemaVersion: PROJECT_SNAPSHOT_VERSION,
    meta: mergeMeta(local, remote, conflicts),
    providers: ('providers' in remote ? remote.providers : []) as never[],
    models: ('models' in remote ? remote.models : []) as never[],
    mcps: ('mcps' in remote ? remote.mcps : []) as never[],
    skills: ('skills' in remote ? remote.skills : []) as never[],
    harness: {
      agents: mergeHarnessEntities(local.harness.agents, remote.harness.agents, 'Agente', conflicts),
      agencies: mergeHarnessEntities(local.harness.agencies, remote.harness.agencies, 'Agência', conflicts),
    },
    memories: mergeMemories(local, remote),
    conversations: mergeConversations(local, remote),
  } as ProjectSnapshot;

  return { merged, conflicts };
}

export function applyConflictResolutions(
  local: ProjectSnapshot,
  remote: ProjectSnapshot,
  conflicts: SnapshotSectionConflict[],
  resolutions: Record<string, 'local' | 'remote'>,
): ProjectSnapshot {
  const { merged } = mergeProjectSnapshots(local, remote);
  const next = structuredClone(merged);

  for (const conflict of conflicts) {
    const pick = resolutions[conflict.key];
    if (!pick) continue;

    const value = pick === 'local' ? conflict.localValue : conflict.remoteValue;

    if (conflict.section === 'meta' && conflict.key in next.meta) {
      (next.meta as Record<string, unknown>)[conflict.key] = value;
      continue;
    }

    if (conflict.section === 'harness' && typeof value === 'object' && value && 'ref' in value) {
      const entity = value as HarnessEntity;
      const isAgent = conflict.key.startsWith('Agente:');
      const collection = isAgent ? next.harness.agents : next.harness.agencies;
      const index = collection.findIndex((item) => item.ref === entity.ref);
      if (index >= 0) {
        collection[index] = entity;
      } else {
        collection.push(entity);
      }
    }
  }

  return next;
}
