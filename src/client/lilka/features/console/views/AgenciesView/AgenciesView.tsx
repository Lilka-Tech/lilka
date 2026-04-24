import { Network } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Breadcrumb } from '@/client/lilka/components/molecules/Breadcrumb';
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
  const [jsonOpen, setJsonOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);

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

  if (!agency) {
    return (
      <>
        <TopBar title={<Breadcrumb items={['Agências']} />} />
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
      {tab === 'editor' && <EditorTab agencyId={agency.id} />}
      {tab === 'exec' && <ExecutionTab agency={agency} />}
      {tab === 'versions' && <VersionsTab agencyId={agency.id} />}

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
