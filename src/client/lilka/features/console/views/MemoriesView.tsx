import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { MemoryExplainerCard } from '@/client/lilka/features/memories/components/MemoryExplainerCard';
import { MemoryScopeDetail, MemoryScopeSelector, useMemoryScopeSelection } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { MemoryTriggerInfoCard } from '@/client/lilka/features/memories/components/MemoryTriggerInfoCard';
import { useMemoryNameMaps } from '@/client/lilka/features/memories/hooks/useMemoryNameMaps';
import {
  formatScopeLabel,
  memoryCardStyle,
  memoryLabelStyle,
  memoryPanelStyle,
  memoryScrollStyle,
  scopeKey,
  scopeTypeLabels,
} from '@/client/lilka/features/memories/memoryUiShared';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

type Tab = 'overview' | 'scope';

const tabs: TopBarTabDef[] = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'scope', label: 'Por escopo' },
];

const statGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
  gap: 10,
};

const statCardStyle: CSSProperties = {
  ...memoryCardStyle,
  padding: 12,
};

const scopeGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

export function MemoriesView() {
  const [tab, setTab] = useState<Tab>('overview');
  const scope = useMemoryScopeSelection();

  return (
    <section style={memoryPanelStyle} aria-label="Memories">
      <TopBar
        icon="DB"
        title="MemPalace"
        subtitle="Memória persistente por usuário, projeto, agência e agente."
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as Tab)}
      />
      {tab === 'scope' && <MemoryScopeSelector scope={scope} />}
      {tab === 'overview' && <MemoryOverviewTab onOpenScope={() => setTab('scope')} />}
      {tab === 'scope' && (
        <div style={memoryScrollStyle}>
          <MemoryScopeDetail scopeType={scope.scopeType} scopeId={scope.effectiveScopeId} ready={scope.ready} showExplainer />
        </div>
      )}
    </section>
  );
}

function MemoryOverviewTab({ onOpenScope }: { onOpenScope: () => void }) {
  const nameMaps = useMemoryNameMaps();
  const profilesQuery = trpc.memoryRouter.queryProfiles.useQuery({});
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery({ active: true });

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

    return [...rows.values()].sort((a, b) =>
      formatScopeLabel(a.scopeType, a.scopeId, nameMaps).localeCompare(formatScopeLabel(b.scopeType, b.scopeId, nameMaps)),
    );
  }, [memoriesQuery.data, nameMaps, profilesQuery.data]);

  const stats = useMemo(() => {
    const profiles = profilesQuery.data ?? [];
    const memories = memoriesQuery.data ?? [];
    const activeProfiles = profiles.filter((profile) => profile.active && profile.content.trim()).length;
    const scopeCount = grouped.length;
    return { activeProfiles, granularCount: memories.length, scopeCount };
  }, [grouped.length, memoriesQuery.data, profilesQuery.data]);

  const groupedByType = useMemo(() => {
    const buckets = new Map<MemoryScopeType, typeof grouped>();
    for (const row of grouped) {
      const list = buckets.get(row.scopeType) ?? [];
      list.push(row);
      buckets.set(row.scopeType, list);
    }
    return buckets;
  }, [grouped]);

  return (
    <div style={memoryScrollStyle}>
      <MemoryExplainerCard />
      <MemoryTriggerInfoCard />

      <div style={statGridStyle}>
        <StatCard label="Escopos com memória" value={stats.scopeCount} />
        <StatCard label="Perfis principais ativos" value={stats.activeProfiles} />
        <StatCard label="Entradas granulares" value={stats.granularCount} />
      </div>

      {profilesQuery.isLoading || memoriesQuery.isLoading ? <InlineStatus>Carregando memórias.</InlineStatus> : null}
      {profilesQuery.isError || memoriesQuery.isError ? <InlineStatus tone="error">Não foi possível carregar memórias.</InlineStatus> : null}

      {!profilesQuery.isLoading && !memoriesQuery.isLoading && grouped.length === 0 && (
        <EmptyState icon={Brain} title="Sem memórias" description="O Memory Manager ainda não registrou contexto no MemPalace." />
      )}

      {[MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT].map((scopeType) => {
        const items = groupedByType.get(scopeType) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={scopeType} style={scopeGroupStyle}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
              {scopeTypeLabels[scopeType]}
            </div>
            {items.map((item) => (
              <div key={scopeKey(item.scopeType, item.scopeId)} style={memoryCardStyle}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere' }}>{formatScopeLabel(item.scopeType, item.scopeId, nameMaps)}</span>
                  <InlineStatus compact style={{ marginLeft: 'auto' }}>
                    {item.memories.length} granulares
                  </InlineStatus>
                </div>
                {item.profile?.content?.trim() ? (
                  <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{truncate(item.profile.content, 220)}</div>
                ) : (
                  <InlineStatus compact>Sem memória principal consolidada.</InlineStatus>
                )}
              </div>
            ))}
          </section>
        );
      })}

      {grouped.length > 0 && (
        <Button size="sm" variant="ghost" onClick={onOpenScope}>
          Explorar por escopo
        </Button>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div style={statCardStyle}>
      <div style={memoryLabelStyle}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--lk-fg)', marginTop: 4 }}>{value}</div>
    </div>
  );
}

function truncate(text: string, max: number): string {
  const normalized = text.trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max).trim()}…`;
}
