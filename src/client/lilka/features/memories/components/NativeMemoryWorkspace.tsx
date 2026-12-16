import { editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryScopeDetail, MemoryScopeSelector, useMemoryScopeSelection } from './MemoryScopePanel';

/**
 * Canonical memory surface: native `.agents/memories/` files, search, and
 * injection policies for a user or project scope. Background extraction,
 * retention, and chronicles are managed exclusively by DotAgents hooks.
 */
export function NativeMemoryWorkspace({ mode, projectId, editable = true }: { mode: 'user' | 'project'; projectId?: string | null; editable?: boolean }) {
  const scope = useMemoryScopeSelection(mode === 'user' ? MemoryScopeType.USER : MemoryScopeType.PROJECT, mode === 'project' ? (projectId ?? null) : null);

  return (
    <div className={editorialStyles.stack} data-memory-workspace={mode}>
      {mode === 'user' ? <MemoryScopeSelector scope={scope} locked={false} /> : null}
      <MemoryScopeDetail
        scopeType={scope.scopeType}
        scopeId={scope.effectiveScopeId}
        ready={scope.ready}
        projectIdForPreview={mode === 'project' ? projectId : null}
        editable={editable}
      />
    </div>
  );
}
