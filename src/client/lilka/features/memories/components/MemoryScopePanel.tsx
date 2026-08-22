import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { useMemoryNameMaps } from '../hooks/useMemoryNameMaps';
import {
  formatScopeLabel,
  MEMORY_MANAGER_AGENT_NAME,
  memoryEntryStyle,
  memoryGranularProductHint,
  memoryLabelStyle,
  scopeInjectionHints,
  scopeTypeLabels,
} from '../memoryUiShared';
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

const scopeTypes = [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT] as const;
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
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();

  const options = useMemo(() => {
    if (scopeType === MemoryScopeType.AGENT) return (agentsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    if (scopeType === MemoryScopeType.AGENCY) return (agenciesQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    if (scopeType === MemoryScopeType.PROJECT) return (projectsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    return [];
  }, [agenciesQuery.data, agentsQuery.data, projectsQuery.data, scopeType]);

  const lockedScopeId = fixedScopeId ?? null;
  const effectiveScopeId = scopeType === MemoryScopeType.USER ? null : (lockedScopeId ?? (scopeId || null));
  const needsScopeId = scopeType !== MemoryScopeType.USER && lockedScopeId == null;
  const ready = !needsScopeId || Boolean(effectiveScopeId);

  return {
    scopeType,
    setScopeType: (next: ScopeType) => {
      if (fixedScopeId != null && next !== initialScopeType) return;
      setScopeTypeState(next);
      if (fixedScopeId == null) setScopeIdState('');
    },
    scopeId: lockedScopeId ?? scopeId,
    setScopeId: (next: string) => {
      if (fixedScopeId != null) return;
      setScopeIdState(next);
    },
    effectiveScopeId,
    needsScopeId,
    ready,
    options,
  };
}

type MemoryScopeSelectorProps = {
  scope: MemoryScopeSelection;
  locked?: boolean;
};

export function MemoryScopeSelector({ scope, locked = false }: MemoryScopeSelectorProps) {
  const nameMaps = useMemoryNameMaps();
  const label =
    scope.ready && scope.scopeType !== MemoryScopeType.USER
      ? formatScopeLabel(scope.scopeType, scope.effectiveScopeId, nameMaps)
      : scopeTypeLabels[scope.scopeType];

  return (
    <div style={selectorStyle}>
      {!locked && (
        <>
          <label style={{ ...fieldStyle, flex: '0 1 180px' }}>
            <span style={memoryLabelStyle}>Escopo</span>
            <select
              value={scope.scopeType}
              onChange={(event) => scope.setScopeType(event.target.value as ScopeType)}
              style={inputStyle}
              aria-label="Escopo da memória"
            >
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
              <select value={scope.scopeId} onChange={(event) => scope.setScopeId(event.target.value)} style={inputStyle} aria-label="Alvo da memória">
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
          <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)' }}>{label}</div>
        </div>
      )}
      <InlineStatus compact>{scopeInjectionHints[scope.scopeType]}</InlineStatus>
    </div>
  );
}

type MemoryScopeDetailProps = {
  scopeType: MemoryScopeType;
  scopeId: string | null;
  ready: boolean;
  showExplainer?: boolean;
  showInjectionPreview?: boolean;
  projectIdForPreview?: string | null;
  agencyIdForPreview?: string | null;
  agentIdForPreview?: string | null;
};

export function MemoryScopeDetail({
  scopeType,
  scopeId,
  ready,
  showExplainer = false,
  showInjectionPreview = true,
  projectIdForPreview,
  agencyIdForPreview,
  agentIdForPreview,
}: MemoryScopeDetailProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const profileQuery = trpc.memoryRouter.queryProfiles.useQuery(ready ? { scopeType, scopeId } : undefined, { enabled: ready });
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery(
    ready ? { scopeType, scopeId, active: true } : { scopeType: MemoryScopeType.USER, active: true },
    { enabled: ready },
  );

  const profile = profileQuery.data?.[0];
  const memories = memoriesQuery.data ?? [];

  if (!ready) {
    return <EmptyState icon={Brain} title="Escopo incompleto" description="Selecione um alvo para ver as memórias deste escopo." density="inline" />;
  }

  const previewProjectId = projectIdForPreview ?? (scopeType === MemoryScopeType.PROJECT ? scopeId : null);
  const previewAgencyId = agencyIdForPreview ?? (scopeType === MemoryScopeType.AGENCY ? scopeId : null);
  const previewAgentId = agentIdForPreview ?? (scopeType === MemoryScopeType.AGENT ? scopeId : null);

  return (
    <>
      {showExplainer && <MemoryExplainerCard compact focus={scopeFocus(scopeType)} />}
      {showInjectionPreview && <MemoryInjectionPreview projectId={previewProjectId} agencyId={previewAgencyId} agentId={previewAgentId} />}

      <div style={memoryEntryStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Memória principal</span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              padding: '2px 7px',
              borderRadius: 999,
              background: 'var(--lk-accent-soft)',
              color: 'var(--lk-accent)',
            }}
          >
            injetada automaticamente
          </span>
          <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginLeft: 'auto' }}>v{profile?.version ?? 0}</span>
        </div>
        {profileQuery.isLoading && <InlineStatus compact>Carregando memória principal…</InlineStatus>}
        {profile?.content?.trim() ? (
          <>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{profile.content}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <InlineStatus compact>{profile.active ? 'Ativa' : 'Inativa'}</InlineStatus>
              {profile.source && <InlineStatus compact>Fonte: {profile.source}</InlineStatus>}
            </div>
          </>
        ) : (
          <EmptyState
            icon={Brain}
            title="Memória principal ainda não consolidada"
            description={`O ${MEMORY_MANAGER_AGENT_NAME} gera diretrizes a partir das entradas granulares. Converse com agentes neste escopo e aguarde a próxima consolidação agendada.`}
            density="inline"
            role="note"
          />
        )}
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Memórias granulares</span>
          <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>{memories.length} entradas</span>
          <Button size="sm" variant="ghost" onClick={() => setShowCreateForm((prev) => !prev)} style={{ marginLeft: 'auto' }}>
            {showCreateForm ? 'Cancelar' : '+ Nova memória'}
          </Button>
        </div>

        {showCreateForm && (
          <CreateMemoryInlineForm
            scopeType={scopeType}
            scopeId={scopeId}
            onSuccess={() => {
              setShowCreateForm(false);
              memoriesQuery.refetch();
            }}
          />
        )}

        <InlineStatus compact style={{ marginBottom: 10 }}>
          {memoryGranularProductHint}
        </InlineStatus>
        {memoriesQuery.isLoading && <InlineStatus>Carregando memórias granulares…</InlineStatus>}
        {memoriesQuery.isError && <InlineStatus tone="error">Não foi possível carregar memórias.</InlineStatus>}
        {!memoriesQuery.isLoading && !memoriesQuery.isError && memories.length === 0 && (
          <EmptyState
            icon={Brain}
            title="Sem memórias granulares"
            description={`Nenhum fato ou correção registrado ainda. Inicie conversas neste escopo para o ${MEMORY_MANAGER_AGENT_NAME} extrair contexto após cada sessão.`}
            density="inline"
            role="note"
          />
        )}
        <div style={{ display: 'grid', gap: 8 }}>
          {memories.map((memory) => (
            <div key={memory.id} style={memoryEntryStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: memory.active ? 'var(--lk-ok)' : 'var(--lk-fg-4)' }} />
                <span style={{ fontSize: 12.5, fontWeight: 650 }}>{memory.title}</span>
                {memory.source && <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginLeft: 'auto' }}>{memory.source}</span>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 6, whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{memory.content}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function scopeFocus(scopeType: MemoryScopeType): 'global' | 'project' | 'agency' | 'agent' {
  if (scopeType === MemoryScopeType.PROJECT) return 'project';
  if (scopeType === MemoryScopeType.AGENCY) return 'agency';
  if (scopeType === MemoryScopeType.AGENT) return 'agent';
  return 'global';
}

const createFormStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-bg-2)',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  marginBottom: 12,
};

const textareaStyle: CSSProperties = {
  ...inputStyle,
  height: 'auto',
  minHeight: 64,
  paddingBlock: 8,
  resize: 'vertical',
};

function CreateMemoryInlineForm({
  scopeType,
  scopeId,
  onSuccess,
}: {
  scopeType: MemoryScopeType;
  scopeId: string | null;
  onSuccess: () => void;
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState('');

  const createMemory = trpc.memoryRouter.createMemory.useMutation({
    onSuccess: () => {
      setTitle('');
      setContent('');
      setTagsText('');
      onSuccess();
    },
  });

  const handleSubmit = () => {
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    createMemory.mutate({
      scopeType,
      scopeId: scopeId ?? undefined,
      title,
      content,
      tags: tags.length > 0 ? tags : null,
      source: 'human',
      active: true,
    });
  };

  const canSubmit = title.trim().length > 0 && content.trim().length > 0 && !createMemory.isPending;

  return (
    <div style={createFormStyle}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--lk-fg)' }}>Nova memória</div>
      {createMemory.isError ? <InlineStatus tone="error">{createMemory.error.message}</InlineStatus> : null}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Título (ex: Preferência de estilo, Contexto do projeto)"
        style={inputStyle}
        maxLength={200}
        aria-label="Título da memória"
      />
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="Conteúdo da memória — fatos, preferências ou instruções que o agente deve lembrar"
        style={textareaStyle}
        rows={3}
        aria-label="Conteúdo da memória"
      />
      <input
        value={tagsText}
        onChange={(e) => setTagsText(e.target.value)}
        placeholder="Tags (separadas por vírgula, opcional)"
        style={inputStyle}
        aria-label="Tags da memória"
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button size="sm" variant="primary" onClick={handleSubmit} disabled={!canSubmit}>
          {createMemory.isPending ? 'Salvando…' : 'Salvar memória'}
        </Button>
      </div>
    </div>
  );
}
