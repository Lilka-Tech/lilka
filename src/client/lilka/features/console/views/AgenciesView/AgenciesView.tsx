import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Breadcrumb } from '@/client/lilka/components/molecules/Breadcrumb';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { trpc } from '@/client/lilka/service';
import { EditorTab } from './EditorTab';
import { ExecutionTab } from './ExecutionTab';
import { VersionsTab } from './VersionsTab';

export type AgencyTabId = 'editor' | 'exec' | 'versions';

export interface AgenciesViewProps {
  /** Currently-selected agency id; when null we show the empty state. */
  selectedAgencyId: string | null;
  onSelectAgency: (id: string) => void;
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
export function AgenciesView({ selectedAgencyId, onSelectAgency }: AgenciesViewProps) {
  const [tab, setTab] = useState<AgencyTabId>(readStoredTab);
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const agencies = agenciesQuery.data ?? [];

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

  const tasksQuery = trpc.tasksRouter.queryTasksByAgency.useQuery({ agencyId: selectedAgencyId ?? '' }, { enabled: !!selectedAgencyId });
  const runningCount = (tasksQuery.data ?? []).filter((t) => t.status === 'running').length;

  const handleTabChange = (next: string) => {
    const id = next as AgencyTabId;
    setTab(id);
    writeStoredTab(id);
  };

  const tabs: TopBarTabDef[] = [
    { id: 'editor', label: 'Editor', icon: 'Agency' },
    { id: 'exec', label: 'Execução', icon: 'Play', count: runningCount || undefined },
    { id: 'versions', label: 'Versões', icon: 'Git' },
  ];

  if (!agency) {
    return (
      <>
        <TopBar title={<Breadcrumb items={['Agências']} />} />
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 13 }}>
          {agenciesQuery.isLoading ? 'Carregando agências…' : 'Nenhuma agência ainda. Crie uma pra começar.'}
        </div>
      </>
    );
  }

  const nextVersionLabel = 'vN'; // without a read on queryVersionsByAgency this is decorative.
  const rightSlot = (
    <>
      <Button size="sm" leftIcon={<Icon name="Code" size="sm" />}>
        JSON
      </Button>
      <Button size="sm" leftIcon={<Icon name="PlayO" size="sm" />}>
        Testar
      </Button>
      {tab === 'editor' ? (
        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />}>
          Publicar {nextVersionLabel}
        </Button>
      ) : (
        <Button variant="accent" size="sm" leftIcon={<Icon name="Bolt" size="sm" />}>
          Nova execução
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
            <Chip>v1</Chip>
          </div>
        }
        tabs={tabs}
        activeTab={tab}
        onTabChange={handleTabChange}
        right={rightSlot}
      />
      {tab === 'editor' && <EditorTab agencyId={agency.id} />}
      {tab === 'exec' && <ExecutionTab agency={agency} />}
      {tab === 'versions' && <VersionsTab agencyId={agency.id} />}
    </>
  );
}
