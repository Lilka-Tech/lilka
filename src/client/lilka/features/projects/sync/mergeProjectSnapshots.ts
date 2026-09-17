import { t as uiText } from '@/client/lilka/i18n';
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

type HarnessEntity = ProjectSnapshot['harness']['agents'][number] | ProjectSnapshot['harness']['agencies'][number];
type RefEntity = { ref: string };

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

function mergeByRef<T extends RefEntity>(localItems: T[], remoteItems: T[]): T[] {
  const byRef = new Map<string, T>(remoteItems.map((item) => [item.ref, item]));
  for (const item of localItems) if (!byRef.has(item.ref)) byRef.set(item.ref, item);
  return [...byRef.values()];
}

function mergeSessionContextHooks(
  localItems: ProjectSnapshot['harness']['sessionContextHooks'],
  remoteItems: ProjectSnapshot['harness']['sessionContextHooks'],
  conflicts: SnapshotSectionConflict[],
): ProjectSnapshot['harness']['sessionContextHooks'] {
  const identity = (item: ProjectSnapshot['harness']['sessionContextHooks'][number]) => item.nativeKey ?? `${item.event}:${item.name}`;
  const byIdentity = new Map(remoteItems.map((item) => [identity(item), item]));
  for (const item of localItems) {
    const key = identity(item);
    const remote = byIdentity.get(key);
    if (!remote) byIdentity.set(key, item);
    else if (stableJson(item) !== stableJson(remote))
      conflicts.push({ section: 'harness', key: `SessionContext:${key}`, label: item.name, localValue: item, remoteValue: remote });
  }
  return [...byIdentity.values()];
}

function mergeArtifacts<T extends { delivery: 'embedded' | 'marketplace' }>(
  localItems: T[],
  remoteItems: T[],
  label: string,
  conflicts: SnapshotSectionConflict[],
): T[] {
  const identity = (item: T) => {
    const value = item as T & { ref?: string; version?: string; artifact?: { ref: string; version: string } };
    return `${value.artifact?.ref ?? value.ref}:${value.artifact?.version ?? value.version}`;
  };
  const byIdentity = new Map(remoteItems.map((item) => [identity(item), item]));
  for (const item of localItems) {
    const key = identity(item);
    const remote = byIdentity.get(key);
    if (!remote) byIdentity.set(key, item);
    else if (stableJson(item) !== stableJson(remote))
      conflicts.push({ section: 'harness', key: `${label}:${key}`, label: `${label} ${key}`, localValue: item, remoteValue: remote });
  }
  return [...byIdentity.values()];
}

function mergeHarnessEntities<T extends HarnessEntity>(localItems: T[], remoteItems: T[], entityLabel: string, conflicts: SnapshotSectionConflict[]): T[] {
  const byRef = new Map<string, T>();

  for (const item of remoteItems) {
    byRef.set(item.ref, item);
  }

  for (const localItem of localItems) {
    const remoteItem = byRef.get(localItem.ref);
    if (!remoteItem) {
      byRef.set(localItem.ref, localItem);
      continue;
    }

    const sameContent = stableJson(localItem) === stableJson(remoteItem);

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
    { key: 'name', label: uiText('account.name.13030d') },
    { key: 'emoji', label: 'Emoji' },
    { key: 'description', label: uiText('components.description.469768') },
    { key: 'visibility', label: uiText('components.visibility.040c89') },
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
  merged.gitOrigins = mergeGitOrigins(local.meta.gitOrigins ?? [], remote.meta.gitOrigins ?? []);

  return merged;
}

function mergeGitOrigins(local: ProjectSnapshot['meta']['gitOrigins'], remote: ProjectSnapshot['meta']['gitOrigins']) {
  const byRef = new Map<string, NonNullable<ProjectSnapshot['meta']['gitOrigins']>[number]>();
  for (const origin of remote) byRef.set(origin.ref, origin);
  for (const origin of local) if (!byRef.has(origin.ref)) byRef.set(origin.ref, origin);
  return [...byRef.values()];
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

  const profile = !local.memories.profile
    ? remote.memories.profile
    : !remote.memories.profile
      ? local.memories.profile
      : new Date(local.memories.profile.updatedAt) >= new Date(remote.memories.profile.updatedAt)
        ? local.memories.profile
        : remote.memories.profile;
  return { profile, entries: [...byRef.values()], scopeSetting };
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

function mergeBehaviors(local: ProjectSnapshot, remote: ProjectSnapshot, conflicts: SnapshotSectionConflict[]): ProjectSnapshot['harness']['behaviors'] {
  const merged = new Map((remote.harness.behaviors ?? []).map((item) => [item.key, item]));
  for (const item of local.harness.behaviors ?? []) {
    const other = merged.get(item.key);
    if (!other) merged.set(item.key, item);
    else if (stableJson(item) !== stableJson(other))
      conflicts.push({
        section: 'harness',
        key: `Behavior:${item.key}`,
        label: uiText('projects.behavior.ae6388', { value0: item.key }),
        localValue: item,
        remoteValue: other,
      });
  }
  return [...merged.values()];
}

export function mergeProjectSnapshots(local: ProjectSnapshot, remote: ProjectSnapshot): MergeProjectSnapshotsResult {
  const conflicts: SnapshotSectionConflict[] = [];

  const merged: ProjectSnapshot = {
    schemaVersion: PROJECT_SNAPSHOT_VERSION,
    meta: mergeMeta(local, remote, conflicts),
    harness: {
      behaviors: mergeBehaviors(local, remote, conflicts),
      sessionContextHooks: mergeSessionContextHooks(local.harness.sessionContextHooks ?? [], remote.harness.sessionContextHooks ?? [], conflicts),
      guides: mergeByRef(local.harness.guides ?? [], remote.harness.guides ?? []),
      acpProviders: mergeByRef(local.harness.acpProviders ?? [], remote.harness.acpProviders ?? []),
      providers: mergeByRef(local.harness.providers, remote.harness.providers),
      models: mergeByRef(local.harness.models, remote.harness.models),
      agents: mergeHarnessEntities(local.harness.agents, remote.harness.agents, uiText('components.agent.354b2d'), conflicts),
      agencies: mergeHarnessEntities(local.harness.agencies, remote.harness.agencies, uiText('components.agency.0a20ba'), conflicts),
      commands: mergeByRef(local.harness.commands, remote.harness.commands),
      mcps: mergeByRef(local.harness.mcps, remote.harness.mcps),
      skills: mergeByRef(local.harness.skills, remote.harness.skills),
      plugins: mergeByRef(local.harness.plugins, remote.harness.plugins),
      tools: mergeArtifacts(local.harness.tools, remote.harness.tools, 'Tool', conflicts),
      toolPacks: mergeArtifacts(local.harness.toolPacks, remote.harness.toolPacks, 'Tool pack', conflicts),
    },
    memories: mergeMemories(local, remote),
    conversations: mergeConversations(local, remote),
    tasks: {
      items: mergeByRef(local.tasks.items, remote.tasks.items),
      comments: mergeByRef(local.tasks.comments, remote.tasks.comments),
      traces: mergeByRef(local.tasks.traces, remote.tasks.traces),
    },
    recordings: mergeByRef(local.recordings, remote.recordings),
    triggers: mergeByRef(local.triggers, remote.triggers),
    improvements: mergeByRef(local.improvements, remote.improvements),
    workspaces: {
      bundles: mergeByRef(local.workspaces.bundles, remote.workspaces.bundles),
      lineages: mergeByRef(local.workspaces.lineages, remote.workspaces.lineages),
      revisionSets: remote.workspaces.revisionSets,
      promotions: remote.workspaces.promotions,
    },
  };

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

    if (conflict.section === 'harness' && conflict.key.startsWith('SessionContext:')) {
      const hook = value as ProjectSnapshot['harness']['sessionContextHooks'][number];
      const identity = (item: typeof hook) => item.nativeKey ?? `${item.event}:${item.name}`;
      next.harness.sessionContextHooks = next.harness.sessionContextHooks.filter((item) => identity(item) !== identity(hook)).concat(hook);
      continue;
    }

    if (conflict.section === 'harness' && conflict.key.startsWith('Behavior:')) {
      const behavior = value as ProjectSnapshot['harness']['behaviors'][number];
      next.harness.behaviors = next.harness.behaviors.filter((item) => item.key !== behavior.key).concat(behavior);
      continue;
    }

    if (conflict.section === 'harness' && typeof value === 'object' && value && 'ref' in value) {
      const entity = value as HarnessEntity;
      const isAgent = conflict.key.startsWith('Agent:') || conflict.key.startsWith('Agente:');
      if (isAgent) {
        const agent = entity as ProjectSnapshot['harness']['agents'][number];
        const index = next.harness.agents.findIndex((item) => item.ref === agent.ref);
        if (index >= 0) next.harness.agents[index] = agent;
        else next.harness.agents.push(agent);
      } else {
        const agency = entity as ProjectSnapshot['harness']['agencies'][number];
        const index = next.harness.agencies.findIndex((item) => item.ref === agency.ref);
        if (index >= 0) next.harness.agencies[index] = agency;
        else next.harness.agencies.push(agency);
      }
    }
  }

  return next;
}
