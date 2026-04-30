import { Network } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Breadcrumb } from '@/client/lilka/components/molecules/Breadcrumb';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import { EditorTab } from './EditorTab';
import { ExecutionTab } from './ExecutionTab';
import { JsonDrawer } from './JsonDrawer';
import { PublishDialog } from './PublishDialog';
import { TestDrawer } from './TestDrawer';
import { VersionsTab } from './VersionsTab';

export type AgencyTabId = 'config' | 'flow' | 'exec' | 'versions';

const AGENCIES_RAIL_W = 280;

const splitStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
};

const railStyle: CSSProperties = {
  width: AGENCIES_RAIL_W,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  overflowY: 'auto',
};

export interface AgenciesViewProps {
  /** Currently-selected agency id; when null we show the empty state. */
  selectedAgencyId: string | null;
  onSelectAgency: (id: string) => void;
  onNewAgency?: () => void;
  newExecutionRequestKey?: number;
}

const AGENCY_TAB_KEY = 'lilka:agencyTab';

function readStoredTab(): AgencyTabId {
  try {
    const v = localStorage.getItem(AGENCY_TAB_KEY);
    if (v === 'config' || v === 'flow' || v === 'exec' || v === 'versions') return v;
  } catch {
    /* ignore */
  }
  return 'config';
}

function writeStoredTab(t: AgencyTabId): void {
  try {
    localStorage.setItem(AGENCY_TAB_KEY, t);
  } catch {
    /* ignore */
  }
}

/**
 * AgenciesView — Breadcrumb + tabs (Editor / Execução / Versões) + dispatch.
 * When no agency is selected yet we auto-pick the first one returned by
 * `queryAgencies`.
 */
export function AgenciesView({ selectedAgencyId, onSelectAgency, onNewAgency, newExecutionRequestKey = 0 }: AgenciesViewProps) {
  const [tab, setTab] = useState<AgencyTabId>(readStoredTab);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [executionOpen, setExecutionOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<AgencyResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const lastHandledExecutionRequestRef = useRef(0);

  const utils = trpc.useUtils();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const agencies = agenciesQuery.data ?? [];
  const profileQuery = trpc.userProfileRouter.queryProfile.useQuery();
  const deleteAgency = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: async (_, variables) => {
      await utils.agencyRouter.queryAgencies.invalidate();
      await agenciesQuery.refetch();
      const nextAgency = agencies.find((item) => item.id !== variables.id) ?? null;
      onSelectAgency(nextAgency?.id ?? '');
      setPendingDelete(null);
      setDeleteError(null);
      setStatusMessage('Agência excluída.');
    },
    onError: (err) => {
      setDeleteError(err.message || 'Falha ao excluir agência.');
    },
  });

  // Auto-select the first agency once the list lands.
  useEffect(() => {
    if (selectedAgencyId) return;
    const first = agencies[0]?.id;
    if (first) onSelectAgency(first);
  }, [agencies, selectedAgencyId, onSelectAgency]);

  useEffect(() => {
    if (!selectedAgencyId || newExecutionRequestKey <= 0 || newExecutionRequestKey === lastHandledExecutionRequestRef.current) return;
    lastHandledExecutionRequestRef.current = newExecutionRequestKey;
    setExecutionOpen(true);
  }, [newExecutionRequestKey, selectedAgencyId]);

  const agency = useMemo(() => {
    if (!selectedAgencyId) return null;
    return agencies.find((a) => a.id === selectedAgencyId) ?? null;
  }, [agencies, selectedAgencyId]);

  const filteredAgencies = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return agencies;
    return agencies.filter((item) => `${item.name} ${item.description ?? ''}`.toLowerCase().includes(term));
  }, [agencies, search]);

  const tasksQuery = trpc.tasksRouter.queryTasksByAgency.useQuery({ agencyId: selectedAgencyId ?? '' }, { enabled: !!selectedAgencyId });
  const runningCount = (tasksQuery.data ?? []).filter((t) => t.status === 'running').length;

  const versionsQuery = trpc.agencyVersionRouter.queryVersionsByAgency.useQuery({ agencyId: selectedAgencyId ?? '' }, { enabled: !!selectedAgencyId });

  const handleTabChange = (next: string) => {
    const id = next as AgencyTabId;
    setTab(id);
    writeStoredTab(id);
  };

  const handleExecutionCreated = () => {
    setTab('exec');
    writeStoredTab('exec');
  };

  const tabs: TopBarTabDef[] = [
    { id: 'config', label: 'Configuração', icon: 'Settings' },
    { id: 'flow', label: 'Fluxograma', icon: 'Agency' },
    { id: 'exec', label: 'Execução', icon: 'Play', count: runningCount || undefined },
    { id: 'versions', label: 'Versões', icon: 'Git' },
  ];

  const agenciesRail = (
    <aside style={railStyle} aria-label="Lista de agências">
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {statusMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12 }}>{statusMessage}</div>}
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input placeholder="Buscar agência…" value={search} onChange={(event) => setSearch(event.target.value)} style={{ ...inputStyle, paddingLeft: 28 }} />
        </div>
        <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onNewAgency}>
          Nova agência
        </Button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', padding: '0 10px 12px', gap: 6 }}>
        {filteredAgencies.length === 0 && !agenciesQuery.isLoading && (
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, padding: '6px 8px' }}>
            {agencies.length === 0 ? 'Nenhuma agência ainda.' : 'Nenhuma agência encontrada.'}
          </div>
        )}

        {filteredAgencies.map((item) => {
          const active = item.id === selectedAgencyId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectAgency(item.id)}
              aria-current={active ? 'true' : undefined}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${active ? 'var(--lk-border)' : 'transparent'}`,
                background: active ? 'var(--lk-panel)' : 'transparent',
                boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                textAlign: 'left',
                cursor: 'pointer',
                width: '100%',
              }}
            >
              <EntityIdentityBadge kind="agency" name={item.name} emoji={item.emoji} size="sm" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 500,
                    fontSize: 13,
                    lineHeight: 1.35,
                    color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.name}
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    lineHeight: 1.35,
                    color: 'var(--lk-fg-3)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.description || 'Sem descrição'}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );

  if (!agency) {
    return (
      <>
        <TopBar
          title={<Breadcrumb items={['Agências']} />}
          right={
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onNewAgency}>
              Nova agência
            </Button>
          }
        />
        <div style={splitStyle}>
          {agenciesRail}
          <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
            {agenciesQuery.isLoading ? (
              <span style={{ color: 'var(--lk-fg-3)', fontSize: 13 }}>Carregando agências…</span>
            ) : (
              <EmptyState
                icon={Network}
                title="Nenhuma agência ainda"
                description="Agências orquestram agentes em pipelines reutilizáveis. Crie a primeira ou importe do marketplace."
              />
            )}
          </div>
        </div>
      </>
    );
  }

  const versions = versionsQuery.data ?? [];
  const currentVersion = versions.find((v) => v.isCurrent) ?? versions[0] ?? null;
  const nextVersionLabel = `v${versions.length + 1}`;
  const authorName = profileQuery.data?.name?.trim() || 'Você';
  const headLabel = currentVersion?.versionLabel ?? 'draft';

  const rightSlot = (
    <>
      <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onNewAgency}>
        Nova agência
      </Button>
      <Button size="sm" leftIcon={<Icon name="Code" size="sm" />} onClick={() => setJsonOpen(true)}>
        JSON
      </Button>
      {tab !== 'config' ? (
        <Button size="sm" leftIcon={<Icon name="Settings" size="sm" />} onClick={() => handleTabChange('config')}>
          Editar
        </Button>
      ) : null}
      <Button
        size="sm"
        leftIcon={<Icon name="Trash" size="sm" />}
        disabled={deleteAgency.isPending}
        onClick={() => {
          setStatusMessage(null);
          setDeleteError(null);
          setPendingDelete(agency);
        }}
      >
        {deleteAgency.isPending ? 'Excluindo...' : 'Excluir'}
      </Button>
      <Button variant="primary" size="sm" leftIcon={<Icon name="Bolt" size="sm" />} onClick={() => setExecutionOpen(true)}>
        Nova execução
      </Button>
      {tab !== 'exec' ? (
        <Button size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={() => setPublishOpen(true)}>
          Publicar {nextVersionLabel}
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      <TopBar
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <EntityIdentityBadge kind="agency" name={agency.name} emoji={agency.emoji} size="sm" />
            <Breadcrumb items={['Agências', agency.name]} />
            <Chip>{headLabel}</Chip>
          </div>
        }
        tabs={tabs}
        activeTab={tab}
        onTabChange={handleTabChange}
        right={rightSlot}
      />
      <div style={splitStyle}>
        {agenciesRail}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
          {tab === 'config' && (
            <AgencyConfigTab
              agency={agency}
              onSaved={async () => {
                await utils.agencyRouter.queryAgencies.invalidate();
                await agenciesQuery.refetch();
                setStatusMessage('Agência atualizada.');
              }}
            />
          )}
          {tab === 'flow' && <EditorTab key={agency.id} agencyId={agency.id} />}
          {tab === 'exec' && <ExecutionTab agency={agency} />}
          {tab === 'versions' && <VersionsTab agencyId={agency.id} />}
        </div>
      </div>

      {jsonOpen && <JsonDrawer agencyId={agency.id} onClose={() => setJsonOpen(false)} />}
      {executionOpen && <TestDrawer agencyId={agency.id} agencyName={agency.name} onCreated={handleExecutionCreated} onClose={() => setExecutionOpen(false)} />}
      {publishOpen && (
        <PublishDialog
          agencyId={agency.id}
          agencyName={agency.name}
          currentVersionLabel={currentVersion?.versionLabel ?? null}
          nextVersionLabel={nextVersionLabel}
          authorName={authorName}
          onClose={() => setPublishOpen(false)}
        />
      )}
      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Excluir agência?"
        message={pendingDelete ? `Isso remove "${pendingDelete.name}" e seu fluxo de steps.` : ''}
        confirmLabel="Excluir"
        variant="danger"
        isPending={deleteAgency.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          if (deleteAgency.isPending) return;
          setPendingDelete(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteAgency.mutate({ id: pendingDelete.id });
        }}
      />
    </>
  );
}

function AgencyConfigTab({ agency, onSaved }: { agency: AgencyResponse; onSaved: () => void | Promise<void> }) {
  const [name, setName] = useState(agency.name);
  const [emoji, setEmoji] = useState(agency.emoji ?? '');
  const [description, setDescription] = useState(agency.description);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => {
      setSavedMessage('Configuração salva.');
      void onSaved();
    },
    onError: (err) => setErrorMessage(err.message || 'Falha ao atualizar agência.'),
  });

  useEffect(() => {
    setName(agency.name);
    setEmoji(agency.emoji ?? '');
    setDescription(agency.description);
    setErrorMessage(null);
    setSavedMessage(null);
  }, [agency]);

  const handleSubmit = () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (!trimmedName) {
      setErrorMessage('Nome é obrigatório.');
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage('Descrição é obrigatória.');
      return;
    }
    setErrorMessage(null);
    setSavedMessage(null);
    updateAgency.mutate({
      id: agency.id,
      name: trimmedName,
      emoji: emoji.trim() || null,
      description: trimmedDescription,
    });
  };

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 22 }}>
      <div
        style={{
          maxWidth: 760,
          background: 'var(--lk-panel)',
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          boxShadow: 'var(--lk-sh-1)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <EntityIdentityBadge kind="agency" name={name} emoji={emoji} size="sm" />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 650, fontSize: 15 }}>Configuração da agência</div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nome, emoji e descrição usados no Console, chat e execuções.</div>
          </div>
        </div>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Nome</span>
            <input value={name} onChange={(event) => setName(event.target.value)} style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Emoji</span>
            <input value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={16} style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Descrição</span>
            <textarea
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              style={{ ...inputStyle, padding: '10px 12px', minHeight: 110, height: 'auto', resize: 'vertical', fontSize: 12 }}
            />
          </label>
          {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
          {savedMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12 }}>{savedMessage}</div>}
        </div>
        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button
            size="sm"
            disabled={updateAgency.isPending}
            onClick={() => {
              setName(agency.name);
              setEmoji(agency.emoji ?? '');
              setDescription(agency.description);
              setErrorMessage(null);
              setSavedMessage(null);
            }}
          >
            Descartar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSubmit} disabled={updateAgency.isPending}>
            {updateAgency.isPending ? 'Salvando...' : 'Salvar'}
          </Button>
        </div>
      </div>
    </div>
  );
}
