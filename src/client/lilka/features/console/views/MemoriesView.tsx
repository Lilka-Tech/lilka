import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6 };
const formStyle: CSSProperties = {
  padding: 16,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
};
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
const labelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3 };
const scopeTypes = [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT] as const;

type Tab = 'overview' | 'principal' | 'memories' | 'automation';
type ScopeType = (typeof scopeTypes)[number];

const tabs: TopBarTabDef[] = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'principal', label: 'Principal' },
  { id: 'memories', label: 'Memórias' },
  { id: 'automation', label: 'Automação' },
];

export function MemoriesView() {
  const [tab, setTab] = useState<Tab>('overview');
  const scope = useMemoryScopeSelection();

  return (
    <section style={rootStyle} aria-label="Memories">
      <TopBar
        icon="Prompt"
        title="Memories"
        subtitle="Contexto persistente por usuário, projeto, agência e agente."
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as Tab)}
      />
      {tab !== 'automation' && tab !== 'overview' && <ScopeSelector scope={scope} />}
      {tab === 'overview' && <MemoryOverviewTab />}
      {tab === 'principal' && <PrincipalMemoryTab scope={scope} />}
      {tab === 'memories' && <MemoriesTab scope={scope} />}
      {tab === 'automation' && <MemoryAutomationTab />}
    </section>
  );
}

function MemoryOverviewTab() {
  const profilesQuery = trpc.memoryRouter.queryProfiles.useQuery({});
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery({ active: true });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();

  const nameMaps = useMemo(
    () => ({
      [MemoryScopeType.AGENT]: new Map((agentsQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.AGENCY]: new Map((agenciesQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.PROJECT]: new Map((projectsQuery.data ?? []).map((item) => [item.id, item.name])),
      [MemoryScopeType.USER]: new Map(),
    }),
    [agenciesQuery.data, agentsQuery.data, projectsQuery.data],
  );

  const grouped = useMemo(() => {
    const profiles = profilesQuery.data ?? [];
    const memories = memoriesQuery.data ?? [];
    const rows = new Map<
      string,
      {
        scopeType: MemoryScopeType;
        scopeId: string | null;
        profile?: (typeof profiles)[number];
        memories: typeof memories;
      }
    >();

    for (const profile of profiles) {
      const key = scopeKey(profile.scopeType, profile.scopeId);
      rows.set(key, { scopeType: profile.scopeType, scopeId: profile.scopeId, profile, memories: [] });
    }

    for (const memory of memories) {
      const key = scopeKey(memory.scopeType, memory.scopeId);
      const row = rows.get(key) ?? { scopeType: memory.scopeType, scopeId: memory.scopeId, memories: [] };
      row.memories.push(memory);
      rows.set(key, row);
    }

    return [...rows.values()].sort((a, b) => scopeLabel(a.scopeType, a.scopeId, nameMaps).localeCompare(scopeLabel(b.scopeType, b.scopeId, nameMaps)));
  }, [memoriesQuery.data, nameMaps, profilesQuery.data]);

  return (
    <div style={listStyle}>
      {profilesQuery.isLoading || memoriesQuery.isLoading ? <InlineStatus>Carregando memórias.</InlineStatus> : null}
      {profilesQuery.isError || memoriesQuery.isError ? <InlineStatus tone="error">Não foi possível carregar memórias.</InlineStatus> : null}
      {!profilesQuery.isLoading && !memoriesQuery.isLoading && grouped.length === 0 && (
        <EmptyState icon={Brain} title="Sem memórias" description="Ainda não há profiles principais nem entradas granulares no MemPalace." />
      )}
      {grouped.map((item) => (
        <div key={scopeKey(item.scopeType, item.scopeId)} style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, minWidth: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere' }}>{scopeLabel(item.scopeType, item.scopeId, nameMaps)}</span>
            <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)', marginLeft: 'auto' }}>{item.scopeType}</span>
          </div>
          {item.profile?.content?.trim() ? (
            <div style={{ marginBottom: 10 }}>
              <div style={labelStyle}>Principal v{item.profile.version}</div>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', marginTop: 4, whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{item.profile.content}</div>
            </div>
          ) : (
            <InlineStatus compact>Sem memória principal consolidada.</InlineStatus>
          )}
          {item.memories.length > 0 && (
            <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
              <div style={labelStyle}>Granulares ({item.memories.length})</div>
              {item.memories.slice(0, 6).map((memory) => (
                <div key={memory.id} style={{ padding: '7px 9px', borderRadius: 6, border: '1px solid var(--lk-divider)', background: 'var(--lk-bg-2)' }}>
                  <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--lk-fg)' }}>{memory.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 3, whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>{memory.content}</div>
                </div>
              ))}
              {item.memories.length > 6 && <InlineStatus compact>Mais {item.memories.length - 6} memórias neste escopo.</InlineStatus>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function useMemoryScopeSelection() {
  const [scopeType, setScopeType] = useState<ScopeType>(MemoryScopeType.USER);
  const [scopeId, setScopeId] = useState<string>('');
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();

  const options = useMemo(() => {
    if (scopeType === MemoryScopeType.AGENT) return (agentsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    if (scopeType === MemoryScopeType.AGENCY) return (agenciesQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    if (scopeType === MemoryScopeType.PROJECT) return (projectsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    return [];
  }, [agenciesQuery.data, agentsQuery.data, projectsQuery.data, scopeType]);

  const effectiveScopeId = scopeType === MemoryScopeType.USER ? null : scopeId || null;
  const needsScopeId = scopeType !== MemoryScopeType.USER;
  const ready = !needsScopeId || Boolean(scopeId);

  return {
    scopeType,
    setScopeType: (next: ScopeType) => {
      setScopeType(next);
      setScopeId('');
    },
    scopeId,
    setScopeId,
    effectiveScopeId,
    needsScopeId,
    ready,
    options,
  };
}

function ScopeSelector({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  return (
    <div style={formStyle}>
      <label style={{ ...fieldStyle, flex: '0 1 180px' }}>
        <span style={labelStyle}>Escopo</span>
        <select
          value={scope.scopeType}
          onChange={(event) => scope.setScopeType(event.target.value as ScopeType)}
          style={inputStyle}
          aria-label="Escopo da memória"
        >
          <option value={MemoryScopeType.USER}>Usuário / global</option>
          <option value={MemoryScopeType.PROJECT}>Projeto</option>
          <option value={MemoryScopeType.AGENCY}>Agência</option>
          <option value={MemoryScopeType.AGENT}>Agente</option>
        </select>
      </label>
      {scope.needsScopeId && (
        <label style={{ ...fieldStyle, flex: '1 1 280px' }}>
          <span style={labelStyle}>Alvo</span>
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
      <InlineStatus compact>
        {scope.scopeType === MemoryScopeType.USER
          ? 'Injetada em todos os prompts.'
          : scope.ready
            ? 'Injetada apenas quando este escopo participa da execução.'
            : 'Selecione um alvo para ver este escopo.'}
      </InlineStatus>
    </div>
  );
}

function PrincipalMemoryTab({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  const profileQuery = trpc.memoryRouter.queryProfiles.useQuery(scope.ready ? { scopeType: scope.scopeType, scopeId: scope.effectiveScopeId } : undefined, {
    enabled: scope.ready,
  });
  const profile = profileQuery.data?.[0];

  if (!scope.ready) return <EmptyPrompt message="Selecione um alvo para ver a memória principal." />;

  return (
    <div style={listStyle}>
      {profileQuery.isLoading && <InlineStatus>Carregando memória principal.</InlineStatus>}
      {profileQuery.isError && <InlineStatus tone="error">Não foi possível carregar a memória principal.</InlineStatus>}
      <div style={{ ...rowStyle, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>Memória principal</span>
          <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginLeft: 'auto' }}>v{profile?.version ?? 0}</span>
        </div>
        {profile?.content?.trim() ? (
          <>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{profile.content}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <InlineStatus compact>{profile.active ? 'Ativa' : 'Inativa'}</InlineStatus>
              {profile.source && <InlineStatus compact>Fonte: {profile.source}</InlineStatus>}
              {profile.updatedBy && <InlineStatus compact>Atualizada por: {profile.updatedBy}</InlineStatus>}
            </div>
          </>
        ) : (
          <EmptyState icon={Brain} title="Sem memória principal" description="O Memory Manager ainda não consolidou este escopo." />
        )}
      </div>
      <InlineStatus compact>Leitura apenas. O Memory Manager atualiza este conteúdo a partir das memórias granulares do escopo.</InlineStatus>
    </div>
  );
}

function MemoriesTab({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery(
    scope.ready ? { scopeType: scope.scopeType, scopeId: scope.effectiveScopeId, active: true } : { scopeType: MemoryScopeType.USER, active: true },
    { enabled: scope.ready },
  );
  const memories = memoriesQuery.data ?? [];

  if (!scope.ready) return <EmptyPrompt message="Selecione um alvo para listar memórias granulares." />;

  return (
    <div style={listStyle}>
      <InlineStatus compact>Leitura apenas. Entradas granulares são criadas e atualizadas pelo Memory Manager.</InlineStatus>
      {memoriesQuery.isLoading && <InlineStatus>Carregando memórias do escopo.</InlineStatus>}
      {memoriesQuery.isError && <InlineStatus tone="error">Não foi possível carregar memórias.</InlineStatus>}
      {!memoriesQuery.isLoading && !memoriesQuery.isError && memories.length === 0 && (
        <EmptyState icon={Brain} title="Sem memórias granulares" description="O Memory Manager ainda não salvou fatos ou correções para este escopo." />
      )}
      {memories.map((memory) => (
        <div key={memory.id} style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: memory.active ? 'var(--lk-ok)' : 'var(--lk-fg-4)' }} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>{memory.title}</span>
            {memory.source && <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginLeft: 'auto' }}>{memory.source}</span>}
          </div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, whiteSpace: 'pre-wrap' }}>{memory.content}</div>
        </div>
      ))}
    </div>
  );
}

function scopeKey(scopeType: MemoryScopeType, scopeId?: string | null): string {
  return `${scopeType}:${scopeId ?? ''}`;
}

function scopeLabel(
  scopeType: MemoryScopeType,
  scopeId: string | null | undefined,
  nameMaps: Record<MemoryScopeType.USER | MemoryScopeType.PROJECT | MemoryScopeType.AGENCY | MemoryScopeType.AGENT, Map<string, string>>,
): string {
  if (scopeType === MemoryScopeType.USER) return 'Usuário / global';
  const name = scopeId ? nameMaps[scopeType]?.get(scopeId) : null;
  if (name) return name;
  if (scopeType === MemoryScopeType.AGENT) return scopeId ? `Agente ${scopeId}` : 'Agente';
  if (scopeType === MemoryScopeType.AGENCY) return scopeId ? `Agência ${scopeId}` : 'Agência';
  if (scopeType === MemoryScopeType.PROJECT) return scopeId ? `Projeto ${scopeId}` : 'Projeto';
  return `${scopeType}${scopeId ? ` ${scopeId}` : ''}`;
}

function MemoryAutomationTab() {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.memoryRouter.queryScopeSettings.useQuery({ scopeType: MemoryScopeType.USER });
  const updateSetting = trpc.memoryRouter.updateScopeSettings.useMutation({ onSuccess: () => utils.memoryRouter.queryScopeSettings.invalidate() });

  const userSetting = (settingsQuery.data ?? []).find(
    (s: { scopeType: string; scopeId?: string | null }) => s.scopeType === MemoryScopeType.USER && !s.scopeId,
  );
  const config = (userSetting?.config ?? {}) as Record<string, unknown>;

  const [enabled, setEnabled] = useState(true);
  const [timeoutMinutes, setTimeoutMinutes] = useState(10);

  useEffect(() => {
    setEnabled(typeof config.autoExtractionEnabled === 'boolean' ? config.autoExtractionEnabled : true);
    setTimeoutMinutes(typeof config.inactivityTimeoutMinutes === 'number' ? config.inactivityTimeoutMinutes : 10);
  }, [config.autoExtractionEnabled, config.inactivityTimeoutMinutes]);

  const handleSave = () => {
    updateSetting.mutate({
      scopeType: MemoryScopeType.USER,
      scopeId: null,
      config: { ...config, autoExtractionEnabled: enabled, inactivityTimeoutMinutes: timeoutMinutes },
    });
  };

  return (
    <div style={listStyle}>
      {settingsQuery.isLoading && <InlineStatus>Carregando configuração do Memory Manager.</InlineStatus>}
      {updateSetting.isError && <InlineStatus tone="error">{updateSetting.error?.message ?? 'Não foi possível salvar.'}</InlineStatus>}
      <div style={rowStyle}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Extração automática de memórias</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <label style={fieldStyle}>
            <span style={labelStyle}>Inatividade da conversa (minutos)</span>
            <input type="number" min={1} value={timeoutMinutes} onChange={(event) => setTimeoutMinutes(Number(event.target.value) || 10)} style={inputStyle} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg-3)', paddingTop: 22 }}>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            Extração automática habilitada
          </label>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <Button size="sm" variant="primary" disabled={updateSetting.isPending} onClick={handleSave}>
            {updateSetting.isPending ? 'Salvando...' : 'Salvar'}
          </Button>
          <InlineStatus compact>{enabled ? `Executa após ${timeoutMinutes}min de inatividade` : 'Desativado'}</InlineStatus>
        </div>
      </div>
    </div>
  );
}

function EmptyPrompt({ message }: { message: string }) {
  return (
    <div style={listStyle}>
      <EmptyState icon={Brain} title="Escopo incompleto" description={message} />
    </div>
  );
}
