import type { CSSProperties } from 'react';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryScopeDetail, MemoryScopeSelector, useMemoryScopeSelection } from './MemoryScopePanel';

const workspaceStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  overflow: 'hidden',
};

/**
 * Canonical memory surface: native memory files, memory engine and capture history
 * for a user or project scope. Memory is not a separate product; it is the same
 * `.agents/` workspace consumed by agents and hooks.
 */
export function NativeMemoryWorkspace({ mode, projectId, editable = true }: { mode: 'user' | 'project'; projectId?: string | null; editable?: boolean }) {
  const scope = useMemoryScopeSelection(mode === 'user' ? MemoryScopeType.USER : MemoryScopeType.PROJECT, mode === 'project' ? (projectId ?? null) : null);

  return (
    <div style={workspaceStyle} data-memory-workspace={mode}>
      <MemoryScopeSelector scope={scope} locked={mode === 'project'} />
      <div style={{ padding: 16, minWidth: 0 }}>
        <MemoryScopeDetail
          scopeType={scope.scopeType}
          scopeId={scope.effectiveScopeId}
          ready={scope.ready}
          projectIdForPreview={mode === 'project' ? projectId : null}
          editable={editable}
        />
      </div>
    </div>
  );
}
