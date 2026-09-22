import { useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { emptyHookDraft, HookActionEditor, type HookDraft } from './HookActionEditor';

export type HookScope = 'user' | 'project' | 'agent';
export interface HookOwner {
  type: HookScope;
  id: string;
}

export function hookOwner(type: HookScope, id: string): HookOwner {
  return { type, id };
}

export function scopeContext(scope: HookScope): string {
  if (scope === 'user') return uiText('hooks.scope.userHelp');
  if (scope === 'project') return uiText('hooks.scope.projectHelp');
  return uiText('hooks.scope.agentHelp');
}

export function ScopedHookConfiguration({
  owner,
  inheritedScopes = [],
  onPersist,
}: {
  owner: HookOwner;
  inheritedScopes?: HookScope[];
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
}) {
  const useHooksQuery = trpc.hookConfigurationRouter?.listHooks?.useQuery ?? (() => ({ data: undefined, refetch: async () => undefined }));
  const query = useHooksQuery({ owner }, { enabled: !onPersist });
  const useCreateHook = trpc.hookConfigurationRouter?.createHook?.useMutation ?? (() => ({ mutate: () => undefined }));
  const create = useCreateHook({ onSuccess: () => query.refetch() });
  const [draft, setDraft] = useState(emptyHookDraft);
  const [savedOwner, setSavedOwner] = useState<HookOwner | null>(null);
  const save = async () => {
    if (onPersist) await onPersist(owner, draft);
    else create.mutate({ draft: toMutationDraft(owner, draft) } as never);
    setSavedOwner(owner);
  };
  return (
    <section aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type}>
      <header>
        <h3>{uiText('hooks.scope.title', { scope: owner.type[0].toUpperCase() + owner.type.slice(1) })}</h3>
        <p>{scopeContext(owner.type)}</p>
      </header>
      {inheritedScopes.length ? <p data-inherited-hook-scopes>{uiText('hooks.scope.inherited', { scopes: inheritedScopes.join(' → ') })}</p> : null}
      {query.data?.length ? <p>{uiText('hooks.scope.ownedCount', { count: query.data.length })}</p> : null}
      <HookActionEditor onChange={setDraft} />
      <button type="button" onClick={() => void save()}>
        {uiText('hooks.scope.save', { scope: owner.type })}
      </button>
      {savedOwner ? (
        <output aria-label={uiText('hooks.scope.savedOwner')}>
          {savedOwner.type}:{savedOwner.id}
        </output>
      ) : null}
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
