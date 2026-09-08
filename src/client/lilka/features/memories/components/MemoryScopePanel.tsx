import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { useMemoryNameMaps } from '../hooks/useMemoryNameMaps';
import { formatScopeLabel, memoryEntryStyle, memoryLabelStyle, scopeInjectionHints, scopeTypeLabels } from '../memoryUiShared';
import { HistoryPanel } from './HistoryPanel';
import { MemoryExplainerCard } from './MemoryExplainerCard';
import { MemoryInjectionPreview } from './MemoryInjectionPreview';

const selectorStyle: CSSProperties = {
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  background: 'var(--lk-panel)',
};
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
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
    () => (scopeType === MemoryScopeType.PROJECT ? (projectsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name })) : []),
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
            <span style={memoryLabelStyle}>Escopo</span>
            <select value={scope.scopeType} onChange={(event) => scope.setScopeType(event.target.value as ScopeType)} style={inputStyle}>
              {scopeTypes.map((type) => (
                <option key={type} value={type}>
                  {scopeTypeLabels[type]}
                </option>
              ))}
            </select>
          </label>
          {scope.needsScopeId && (
            <label style={{ ...fieldStyle, flex: '1 1 280px' }}>
              <span style={memoryLabelStyle}>Alvo</span>
              <select value={scope.scopeId} onChange={(event) => scope.setScopeId(event.target.value)} style={inputStyle}>
                <option value="">Selecione</option>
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
          <span style={memoryLabelStyle}>Escopo fixo</span>
          <div style={{ fontSize: 13, fontWeight: 650 }}>{label}</div>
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
  if (!ready) return <EmptyState icon={Brain} title="Escopo incompleto" description="Selecione um alvo para ver as memórias deste escopo." density="inline" />;
  const target = {
    scopeType: scopeType === MemoryScopeType.USER ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT,
    projectId: scopeType === MemoryScopeType.PROJECT ? scopeId : null,
  };
  return (
    <>
      {showExplainer && <MemoryExplainerCard compact focus={scopeType === MemoryScopeType.PROJECT ? 'project' : 'global'} />}
      {showInjectionPreview && <MemoryInjectionPreview projectId={projectIdForPreview ?? (scopeType === MemoryScopeType.PROJECT ? scopeId : null)} />}
      <div style={{ display: 'grid', gap: 10 }}>
        <RuntimeCard
          backend={MemoryBackendKind.OPERATIONAL}
          title="ai-memory · memória operacional primária"
          detail="Briefing e recuperação contextual injetados nas execuções. Escrita somente por agentes autorizados."
          target={target}
          editable={editable}
        />
        <RuntimeCard
          backend={MemoryBackendKind.INVESTIGATIVE}
          title="MemPalace · memória investigativa"
          detail="Evidência detalhada e recuperação profunda, consultada sob demanda."
          target={target}
          editable={editable}
        />
      </div>
      <HistoryPanel projectId={target.projectId ?? undefined} editable={editable} />
    </>
  );
}

function RuntimeCard({
  backend,
  title,
  detail,
  target,
  editable = true,
}: {
  backend: MemoryBackendKind;
  title: string;
  detail: string;
  target: { scopeType: MemoryStoreScopeType; projectId: string | null };
  editable?: boolean;
}) {
  const utils = trpc.useUtils();
  const status = trpc.memoryRouter.queryRuntimeStatus.useQuery({ backend, ...target });
  const overview = trpc.memoryRouter.queryRuntimeOverview.useQuery(
    { backend, ...target },
    { enabled: !!status.data && !['missing', 'degraded', 'installing', 'upgrading'].includes(status.data.status) },
  );
  const install = trpc.memoryRouter.installRuntime.useMutation({ onSuccess: () => void utils.memoryRouter.queryRuntimeStatus.invalidate() });
  useEffect(() => {
    if (overview.dataUpdatedAt || overview.errorUpdatedAt)
      void utils.memoryRouter.queryRuntimeStatus.invalidate({ backend, scopeType: target.scopeType, projectId: target.projectId });
  }, [overview.dataUpdatedAt, overview.errorUpdatedAt, backend, target.scopeType, target.projectId, utils]);
  return (
    <div style={memoryEntryStyle}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <strong style={{ fontSize: 13 }}>{title}</strong>
        <InlineStatus compact style={{ marginLeft: 'auto' }}>
          {status.data?.status === 'ready' ? 'Processo conectado' : (status.data?.status ?? (status.isLoading ? 'verificando' : 'indisponível'))}
        </InlineStatus>
      </div>
      <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 6 }}>{detail}</div>
      {status.data && (
        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginTop: 8, overflowWrap: 'anywhere' }}>
          v{status.data.runtimeVersion || 'não instalada'} · {status.data.dataDir}
        </div>
      )}
      {overview.data?.initialization?.state === 'new' && (
        <InlineStatus style={{ marginTop: 8 }}>
          Store ainda não inicializado. Nenhuma escrita de memória foi registrada pelo Lilka; consultar esta tela não cria dados.
        </InlineStatus>
      )}
      {overview.data?.content && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--lk-fg-2)' }}>
            {backend === MemoryBackendKind.OPERATIONAL ? 'Ver briefing atual' : 'Ver estado investigativo'}
          </summary>
          <pre style={{ margin: '8px 0 0', maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 11, color: 'var(--lk-fg-3)' }}>
            {overview.data.content}
          </pre>
        </details>
      )}
      {editable && ['missing', 'degraded'].includes(status.data?.status ?? '') && (
        <Button size="sm" variant="ghost" disabled={install.isPending} onClick={() => install.mutate({ backend })} style={{ marginTop: 10 }}>
          {install.isPending ? 'Preparando…' : status.data?.status === 'degraded' ? 'Preparar runtime local' : 'Instalar runtime local'}
        </Button>
      )}
      {status.data?.status === 'degraded' && (
        <InlineStatus style={{ marginTop: 8 }}>
          O runtime precisa de preparação antes do uso. A preparação pode baixar arquivos públicos do modelo; não envia suas memórias.
        </InlineStatus>
      )}
      {(status.isError || install.isError || overview.isError) && (
        <InlineStatus tone="error" style={{ marginTop: 8 }}>
          {install.error?.message ?? status.error?.message ?? overview.error?.message}
        </InlineStatus>
      )}
    </div>
  );
}
