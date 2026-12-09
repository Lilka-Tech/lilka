import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type DotAgentsHookDocument, parseHookYaml, portableDocumentToDraft } from '@/server/shared/dotagents';
import type { HookPlanDefinition } from '../../application/planning/effective-hook-plan-resolver';

export type DotAgentsHookSourceRoot = {
  scope: 'user' | 'project' | 'subproject';
  root: string;
  /** Project owning this root, used to attribute documents during a global scan. */
  projectId?: string;
};
export type DotAgentsHookSourceOwners = { user: string; project: string; agent: string };

/** Lowest to highest precedence. */
const SCOPE_PRECEDENCE: DotAgentsHookSourceRoot['scope'][] = ['user', 'project', 'subproject'];
const METADATA_FILES = new Set(['bindings.yaml', 'hooks.lock.yaml']);
const YAML_FILE = /\.(?:yaml|yml)$/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Deterministic UUID (v4 shape) for identities that are not UUIDs yet. */
function stableUuid(...parts: string[]): string {
  const hex = createHash('sha256').update(parts.join('\0')).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type DocumentWithProvenance = DotAgentsHookDocument & { id?: string; owner_id?: string; revision?: number };

/**
 * File-backed `HookDefinitionSource`: reads `.agents/hooks/*.yaml` from the user,
 * project and subproject roots and attributes each document to an owner.
 *
 * Identity is the document `id` when present, else its `name`; the higher scope
 * replaces the lower one. Action ids are derived from the step position so a
 * reload never changes the plan revision for unchanged files.
 */
export class DotAgentsHookDefinitionSource {
  private readonly cache = new Map<string, { mtimeMs: number; definition: HookPlanDefinition | null }>();

  constructor(
    private readonly options: {
      roots: () => Promise<DotAgentsHookSourceRoot[]>;
      owners: () => DotAgentsHookSourceOwners;
      resolveAgent?: (name: string) => Promise<string | null>;
      resolveReference?: (kind: never, value: string) => string;
    },
  ) {}

  /** Drops the mtime cache and the next read re-parses every file. */
  async invalidate(): Promise<void> {
    this.cache.clear();
  }

  async listForOwner(ownerType: 'user' | 'project' | 'agent', ownerId: string): Promise<HookPlanDefinition[]> {
    const definitions = await this.load();
    return definitions.filter((definition) => definition.ownerType === ownerType && definition.ownerId === ownerId);
  }

  async findDefinition(id: string): Promise<HookPlanDefinition | null> {
    return (await this.load()).find((definition) => definition.id === id) ?? null;
  }

  private async load(): Promise<HookPlanDefinition[]> {
    const roots = (await this.options.roots()).slice().sort((left, right) => SCOPE_PRECEDENCE.indexOf(left.scope) - SCOPE_PRECEDENCE.indexOf(right.scope));
    const byIdentity = new Map<string, HookPlanDefinition>();
    for (const root of roots) {
      const directory = join(root.root, 'hooks');
      const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isFile() || !YAML_FILE.test(entry.name) || METADATA_FILES.has(entry.name)) continue;
        const definition = await this.read(join(directory, entry.name), root);
        if (definition) byIdentity.set(definition.id, definition);
      }
    }
    return [...byIdentity.values()];
  }

  private async read(path: string, root: DotAgentsHookSourceRoot): Promise<HookPlanDefinition | null> {
    const { mtimeMs } = await stat(path).catch(() => ({ mtimeMs: 0 }));
    const cached = this.cache.get(path);
    if (cached && cached.mtimeMs === mtimeMs) return cached.definition;
    const document = parseHookYaml(await readFile(path, 'utf8')) as DocumentWithProvenance;
    const owner = await this.ownerOf(document, root);
    const definition = owner ? this.toDefinition(path, document, owner) : null;
    this.cache.set(path, { mtimeMs, definition });
    return definition;
  }

  private async ownerOf(
    document: DocumentWithProvenance,
    root: DotAgentsHookSourceRoot,
  ): Promise<{ type: 'user' | 'project' | 'agent'; id: string } | null> {
    const owners = this.options.owners();
    if (document.scope === 'user') return { type: 'user', id: document.owner_id ?? owners.user };
    if (document.scope === 'agent') {
      if (document.owner_id) return { type: 'agent', id: document.owner_id };
      const resolved = document.agent ? await this.options.resolveAgent?.(document.agent) : null;
      return resolved ? { type: 'agent', id: resolved } : null;
    }
    // A global scan knows the owning project per root; a single-scope scan has one owner.
    return { type: 'project', id: document.owner_id ?? root.projectId ?? owners.project };
  }

  private toDefinition(path: string, document: DocumentWithProvenance, owner: { type: 'user' | 'project' | 'agent'; id: string }): HookPlanDefinition {
    const rawIdentity = document.id?.trim() || document.name;
    // The API contract requires UUID identities; documents without one get a
    // deterministic UUID so the plan stays stable across reads and scopes.
    const identity = UUID_PATTERN.test(rawIdentity) ? rawIdentity : stableUuid('hook', rawIdentity);
    const draft = portableDocumentToDraft(document, {
      resolveReference: this.options.resolveReference as never,
    });
    return {
      id: identity,
      ownerType: owner.type,
      ownerId: owner.id,
      event: draft.event,
      resolution: draft.resolution,
      enabled: draft.enabled,
      order: draft.order,
      condition: draft.condition,
      decisionPrelude: (document.decision_prelude ?? null) as never,
      // The YAML owns the revision so file-backed mutations keep optimistic concurrency.
      revision: typeof document.revision === 'number' && document.revision > 0 ? document.revision : 1,
      sourcePath: path,
      actions: draft.actions.map((action, index) => ({
        id: stableUuid(identity, String(index), action.config.kind),
        enabled: action.enabled,
        order: action.order,
        parallel: action.parallel,
        revision: 1,
        condition: action.condition,
        config: action.config,
        failurePolicy: action.failurePolicy,
      })),
    };
  }
}
