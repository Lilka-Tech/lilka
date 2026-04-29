import { Network } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Breadcrumb } from '@/client/lilka/components/molecules/Breadcrumb';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { EditorTab } from './EditorTab';
import { ExecutionTab } from './ExecutionTab';
import { JsonDrawer } from './JsonDrawer';
import { PublishDialog } from './PublishDialog';
import { TestDrawer } from './TestDrawer';
import { VersionsTab } from './VersionsTab';

export type AgencyTabId = 'editor' | 'exec' | 'versions';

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
  zenMode?: boolean;
}

const AGENCY_TAB_KEY = 'lilka:agencyTab';

function readStoredTab(): AgencyTabId {
  try {
    const v = localStorage.getItem(AGENCY_TAB_KEY);
    if (v === 'editor' || v === 'exec' || v === 'versions') return v;
  } catch {
    /* ignore */
  }
  return 'editor';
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
export function AgenciesView({ selectedAgencyId, onSelectAgency, onNewAgency, zenMode = false }: AgenciesViewProps) {
  const [tab, setTab] = useState<AgencyTabId>(readStoredTab);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [search, setSearch] = useState('');

  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const agencies = agenciesQuery.data ?? [];
  const profileQuery = trpc.userProfileRouter.queryProfile.useQuery();

  // Auto-select the first agency once the list lands.
  useEffect(() => {
    if (selectedAgencyId) return;
    const first = agencies[0]?.id;
    if (first) onSelectAgency(first);
  }, [agencies, selectedAgencyId, onSelectAgency]);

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

  const handleTestCreated = () => {
    setTab('exec');
    writeStoredTab('exec');
  };

  const tabs: TopBarTabDef[] = [
    { id: 'editor', label: 'Editor', icon: 'Agency' },
    { id: 'exec', label: 'Execução', icon: 'Play', count: runningCount || undefined },
    { id: 'versions', label: 'Versões', icon: 'Git' },
  ];

  const agenciesRail = (
    <aside style={railStyle} aria-label="Lista de agências">
      <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ position: 'relative' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input placeholder="Buscar agência…" value={search} onChange={(event) => setSearch(event.target.value)} style={{ ...inputStyle, paddingLeft: 28 }} />
        </div>
        <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onNewAgency}>
          Nova agência
        </Button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', padding: '0 8px 8px', gap: 2 }}>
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
                alignItems: 'center',
                gap: 10,
                padding: 8,
                borderRadius: 6,
                border: 0,
                background: active ? 'var(--lk-panel)' : 'transparent',
                boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                textAlign: 'left',
                cursor: 'pointer',
                width: '100%',
              }}
            >
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 5,
                  background: 'var(--lk-accent-soft)',
                  color: 'var(--lk-accent)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Icon name="Agency" size="sm" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 500,
                    fontSize: 12.5,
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
                    fontSize: 10.5,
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
      <Button size="sm" leftIcon={<Icon name="PlayO" size="sm" />} onClick={() => setTestOpen(true)}>
        Testar
      </Button>
      {tab === 'exec' ? (
        <Button variant="accent" size="sm" leftIcon={<Icon name="Bolt" size="sm" />} onClick={() => setTestOpen(true)}>
          Nova execução
        </Button>
      ) : (
        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={() => setPublishOpen(true)}>
          Publicar {nextVersionLabel}
        </Button>
      )}
    </>
  );

  return (
    <>
      <TopBar
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
          {tab === 'editor' && <EditorTab key={agency.id} agencyId={agency.id} zenMode={zenMode} />}
          {tab === 'exec' && <ExecutionTab agency={agency} />}
          {tab === 'versions' && <VersionsTab agencyId={agency.id} />}
        </div>
      </div>

      {jsonOpen && <JsonDrawer agencyId={agency.id} onClose={() => setJsonOpen(false)} />}
      {testOpen && <TestDrawer agencyId={agency.id} agencyName={agency.name} onCreated={handleTestCreated} onClose={() => setTestOpen(false)} />}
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
    </>
  );
}
