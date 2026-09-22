import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { emptyHookDraft, HookActionEditor, type HookDraft } from './HookActionEditor';

export type HookScope = 'user' | 'project' | 'agent';
export interface HookOwner { type: HookScope; id: string }

export function hookOwner(type: HookScope, id: string): HookOwner {
  return { type, id };
}

export function scopeContext(scope: HookScope): string {
  if (scope === 'user') return 'Personal defaults. User memory stays private and separate from project memory.';
  if (scope === 'project') return 'Project hooks compose with visible User defaults and never copy them.';
  return 'Agent hooks show the full effective User → Project → Agent plan without duplicating inherited configuration.';
}

export function ScopedHookConfiguration({ owner, inheritedScopes = [], onPersist }: { owner: HookOwner; inheritedScopes?: HookScope[]; onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void> }) {
  const query = trpc.hookConfigurationRouter.listHooks.useQuery({ owner }, { enabled: !onPersist });
  const create = trpc.hookConfigurationRouter.createHook.useMutation({ onSuccess: () => query.refetch() });
  const [draft, setDraft] = useState(emptyHookDraft);
  const [savedOwner, setSavedOwner] = useState<HookOwner | null>(null);
  const save = async () => {
    if (onPersist) await onPersist(owner, draft);
    else create.mutate({ draft: toMutationDraft(owner, draft) } as never);
    setSavedOwner(owner);
  };
  return (
    <section aria-label={`${owner.type} Hook configuration`} data-hook-scope={owner.type}>
      <header><h3>{owner.type[0].toUpperCase() + owner.type.slice(1)} Hooks</h3><p>{scopeContext(owner.type)}</p></header>
      {inheritedScopes.length ? <p aria-label="Inherited Hook scopes">Inherited: {inheritedScopes.join(' → ')}</p> : null}
      {query.data?.length ? <p>{query.data.length} owned configuration(s)</p> : null}
      <HookActionEditor onChange={setDraft} />
      <button type="button" onClick={() => void save()}>Save {owner.type} Hook</button>
      {savedOwner ? <output aria-label="Saved Hook owner">{savedOwner.type}:{savedOwner.id}</output> : null}
    </section>
  );
}

function toMutationDraft(owner: HookOwner, draft: HookDraft) {
  return {
    owner,
    event: { boundary: draft.boundary, phase: draft.phase },
    resolution: draft.resolution,
    enabled: draft.enabled,
    order: 0,
    condition: draft.condition ? JSON.parse(draft.condition) : null,
    actions: [],
  };
}
