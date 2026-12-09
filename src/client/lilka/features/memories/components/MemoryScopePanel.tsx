import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { useMemoryNameMaps } from '../hooks/useMemoryNameMaps';
import { formatScopeLabel, memoryLabelStyle, scopeInjectionHints, scopeTypeLabels } from '../memoryUiShared';
import { HistoryPanel } from './HistoryPanel';
import { MemoryEnginePanel } from './MemoryEnginePanel';
import { MemoryExplainerCard } from './MemoryExplainerCard';
import { MemoryInjectionPreview } from './MemoryInjectionPreview';
import { MemoryPolicyPanel } from './MemoryPolicyPanel';
import { NativeMemoryPanel } from './NativeMemoryPanel';

const selectorStyle: CSSProperties = {
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  background: 'var(--lk-panel)',
};
const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};
const scopeTypes = [MemoryScopeType.USER, MemoryScopeType.PROJECT] as const;
type ScopeType = (typeof scopeTypes)[number];

export type MemoryScopeSelection = {
  scopeType: ScopeType;
  scopeId: string;
  effectiveScopeId: string | null;
  needsScopeId: boolean;
  ready: boolean;
  options: Array<{ id: string; name: string }>;
  setScopeType: (next: ScopeType) => void;
  setScopeId: (next: string) => void;
};

export function useMemoryScopeSelection(initialScopeType: ScopeType = MemoryScopeType.USER, fixedScopeId?: string | null): MemoryScopeSelection {
  const [scopeType, setScopeTypeState] = useState<ScopeType>(initialScopeType);
  const [scopeId, setScopeIdState] = useState(fixedScopeId ?? '');
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const options = useMemo(
    () =>
      scopeType === MemoryScopeType.PROJECT
        ? (projectsQuery.data ?? []).map((item) => ({
            id: item.id,
            name: item.name,
          }))
        : [],
    [projectsQuery.data, scopeType],
  );
  const lockedScopeId = fixedScopeId ?? null;
  const effectiveScopeId = scopeType === MemoryScopeType.USER ? null : (lockedScopeId ?? (scopeId || null));
  const needsScopeId = scopeType !== MemoryScopeType.USER && lockedScopeId == null;
  return {
    scopeType,
    scopeId: lockedScopeId ?? scopeId,
    effectiveScopeId,
    needsScopeId,
    ready: !needsScopeId || Boolean(effectiveScopeId),
    options,
    setScopeType: (next) => {
      if (fixedScopeId != null && next !== initialScopeType) return;
      setScopeTypeState(next);
      if (fixedScopeId == null) setScopeIdState('');
    },
    setScopeId: (next) => {
      if (fixedScopeId == null) setScopeIdState(next);
    },
  };
}

export function MemoryScopeSelector({ scope, locked = false }: { scope: MemoryScopeSelection; locked?: boolean }) {
  const names = useMemoryNameMaps();
  const label =
    scope.ready && scope.scopeType !== MemoryScopeType.USER
      ? formatScopeLabel(scope.scopeType, scope.effectiveScopeId, names)
      : scopeTypeLabels[scope.scopeType];
  return (
    <div style={selectorStyle}>
      {!locked && (
        <>
          <label style={{ ...fieldStyle, flex: '0 1 180px' }}>
            <span style={memoryLabelStyle}>{uiText('components.scope.baad90')}</span>
            <select className="lk-select lk-control-compact" value={scope.scopeType} onChange={(event) => scope.setScopeType(event.target.value as ScopeType)}>
              {scopeTypes.map((type) => (
                <option key={type} value={type}>
                  {scopeTypeLabels[type]}
                </option>
              ))}
            </select>
          </label>
          {scope.needsScopeId && (
            <label style={{ ...fieldStyle, flex: '1 1 280px' }}>
              <span style={memoryLabelStyle}>{uiText('components.target.58a82d')}</span>
              <select className="lk-select lk-control-compact" value={scope.scopeId} onChange={(event) => scope.setScopeId(event.target.value)}>
                <option value="">{uiText('components.select.ba8aed')}</option>
                {scope.options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      {locked && (
        <div style={{ ...fieldStyle, flex: '1 1 240px' }}>
          <span style={memoryLabelStyle}>{uiText('components.fixed.scope.a1e7ca')}</span>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{label}</div>
        </div>
      )}
      <InlineStatus compact>{scopeInjectionHints[scope.scopeType]}</InlineStatus>
    </div>
  );
}

export function MemoryScopeDetail({
  scopeType,
  scopeId,
  ready,
  showExplainer = false,
  showInjectionPreview = true,
  projectIdForPreview,
  editable = true,
}: {
  scopeType: MemoryScopeType;
  scopeId: string | null;
  ready: boolean;
  showExplainer?: boolean;
  showInjectionPreview?: boolean;
  projectIdForPreview?: string | null;
  editable?: boolean;
}) {
  if (!ready)
    return (
      <EmptyState
        icon="Brain"
        title={uiText('components.incomplete.scope.f038c7')}
        description={uiText('memories.select.a.target.to.view.memories.in.this.scope.7b4557')}
        density="inline"
      />
    );
  const target = {
    scopeType: scopeType === MemoryScopeType.USER ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT,
    projectId: scopeType === MemoryScopeType.PROJECT ? scopeId : null,
  };
  return (
    <div className="memory-stack">
      {showExplainer && <MemoryExplainerCard compact focus={scopeType === MemoryScopeType.PROJECT ? 'project' : 'global'} />}
      {showInjectionPreview && <MemoryInjectionPreview projectId={projectIdForPreview ?? (scopeType === MemoryScopeType.PROJECT ? scopeId : null)} />}
      <MemoryPolicyPanel projectId={projectIdForPreview ?? (scopeType === MemoryScopeType.PROJECT ? scopeId : null)} editable={editable} />
      <NativeMemoryPanel key={`${target.scopeType}:${target.projectId ?? 'user'}`} target={target} editable={editable} />
      <MemoryEnginePanel target={target} editable={editable} />
      <HistoryPanel projectId={target.projectId ?? undefined} editable={editable} />
    </div>
  );
}
