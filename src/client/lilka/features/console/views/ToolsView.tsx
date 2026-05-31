// @ts-nocheck
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';
import { filterConsoleToolCatalog } from './toolCatalogFilters';

type ToolItem = {
  id: string;
  name: string;
  description: string;
  source: string;
  parametersSchema?: Record<string, unknown> | null;
  isActive?: boolean;
  version?: string | null;
  groupId?: string | null;
  group?: { id: string; name: string; slug: string; icon: string | null } | null;
};

type ToolGroupItem = {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string | null;
};

type ToolSection = {
  id: string;
  title: string;
  description?: string;
  items: ToolItem[];
};

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  padding: '18px 22px 14px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 10,
  flexWrap: 'wrap',
};

const contentStyle: CSSProperties = {
  flex: 1,
  flexBasis: 0,
  minHeight: 0,
  minWidth: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '18px 22px 28px',
  scrollPaddingBottom: 28,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const sectionStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-1)',
  overflow: 'clip',
  flexShrink: 0,
};

const sectionHeaderStyle: CSSProperties = {
  width: '100%',
  padding: '12px 14px',
  border: 0,
  borderBottom: '1px solid var(--lk-divider)',
  background: 'transparent',
  color: 'var(--lk-fg)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
};

const cardGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))',
  gap: 8,
  padding: 12,
};

const toolCardStyle: CSSProperties = {
  minWidth: 0,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
};

const stateBoxStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
  lineHeight: 1.5,
  padding: '14px 16px',
};

export function ToolsView() {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(() => new Set());
  const toolsQuery = trpc.toolRouter.queryTools.useQuery();
  const groupsQuery = trpc.toolGroupRouter.queryToolGroups.useQuery();
  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();

  const tools = (toolsQuery.data ?? []) as ToolItem[];
  const groups = (groupsQuery.data ?? []) as ToolGroupItem[];
  const mcpNames = useMemo(() => (mcpsQuery.data ?? []).map((mcp) => mcp.name), [mcpsQuery.data]);
  const catalogTools = useMemo(() => filterConsoleToolCatalog(tools, mcpNames), [mcpNames, tools]);
  const sourceOptions = useMemo(() => ['all', ...Array.from(new Set(catalogTools.map((tool) => tool.source).filter(Boolean))).sort()], [catalogTools]);
  const sections = useMemo(() => groupTools(catalogTools, groups, search, sourceFilter), [catalogTools, groups, search, sourceFilter]);
  const visibleCount = sections.reduce((sum, section) => sum + section.items.length, 0);
  const isLoading = toolsQuery.isLoading || groupsQuery.isLoading || mcpsQuery.isLoading;
  const loadError = toolsQuery.error ?? groupsQuery.error ?? mcpsQuery.error;
  const hasVisibleTools = sections.length > 0;
  const hasBlockingLoadError = Boolean(loadError && !hasVisibleTools);
  const hasDegradedLoadError = Boolean(loadError && hasVisibleTools);
  const toggleGroup = (groupId: string) => {
    setCollapsedGroupIds((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return (
    <section style={rootStyle} aria-label="Tools do Console">
      <header style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 260px' }}>
          <Icon name="Tool" size="md" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 16, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Tools</div>
              <Chip className="lk-mono">{visibleCount}</Chip>
            </div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1, lineHeight: 1.35 }}>
              Ferramentas executáveis que agentes podem invocar durante uma execução.
            </div>
          </div>
        </div>
        <search style={toolbarStyle} aria-label="Filtros de tools">
          <div style={{ position: 'relative', minWidth: 220 }}>
            <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar tool..." style={{ ...inputStyle, paddingLeft: 28 }} />
          </div>
          <select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} style={{ ...inputStyle, width: 180 }}>
            {sourceOptions.map((source) => (
              <option key={source} value={source}>
                {source === 'all' ? 'Todas as origens' : source}
              </option>
            ))}
          </select>
        </search>
      </header>

      <div style={contentStyle}>
        {isLoading ? <div style={stateBoxStyle}>Carregando tools...</div> : null}
        {hasBlockingLoadError ? (
          <div style={{ ...stateBoxStyle, color: 'var(--lk-err)' }}>
            Não foi possível carregar as tools. Confirme se o backend Lilka está rodando em `localhost:3000` e tente novamente.
          </div>
        ) : null}
        {hasDegradedLoadError ? <div style={stateBoxStyle}>Catálogo parcialmente carregado; algumas origens podem estar indisponíveis.</div> : null}
        {!isLoading && !hasBlockingLoadError && sections.length === 0 ? (
          <div style={stateBoxStyle}>Nenhuma tool encontrada.</div>
        ) : (
          sections.map((section) => (
            <ToolSectionView key={section.id} section={section} collapsed={collapsedGroupIds.has(section.id)} onToggle={() => toggleGroup(section.id)} />
          ))
        )}
      </div>
    </section>
  );
}

function ToolSectionView({ section, collapsed, onToggle }: { section: ToolSection; collapsed: boolean; onToggle: () => void }) {
  return (
    <section style={sectionStyle}>
      <button type="button" style={sectionHeaderStyle} aria-expanded={!collapsed} onClick={onToggle}>
        <Icon name={collapsed ? 'ChevR' : 'Chev'} size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
        <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 650 }}>{section.title}</div>
          {section.description ? <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{section.description}</div> : null}
        </div>
        <Chip className="lk-mono">{section.items.length}</Chip>
      </button>
      {!collapsed ? (
        <div style={cardGridStyle}>
          {section.items.map((tool) => (
            <article key={tool.id} style={toolCardStyle}>
              <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)', marginTop: 2, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                  <div className="lk-mono" style={{ flex: '1 1 160px', minWidth: 0, fontSize: 12.5, fontWeight: 700, overflowWrap: 'anywhere' }}>
                    {tool.name}
                  </div>
                  <Chip tone={tool.isActive === false ? 'default' : 'ok'}>{tool.isActive === false ? 'inativa' : 'ativa'}</Chip>
                </div>
                <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5, lineHeight: 1.4, marginTop: 4, overflowWrap: 'anywhere' }}>{tool.description}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  <Chip className="lk-mono">{tool.source}</Chip>
                  {tool.version ? <Chip className="lk-mono">v{tool.version}</Chip> : null}
                  {tool.parametersSchema ? <Chip>schema</Chip> : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function groupTools(tools: ToolItem[], groups: ToolGroupItem[], queryRaw: string, sourceFilter: string): ToolSection[] {
  const query = queryRaw.trim().toLowerCase();
  const filtered = tools.filter((tool) => {
    const matchesQuery =
      !query || `${tool.name} ${tool.description} ${tool.source} ${tool.group?.name ?? ''} ${tool.group?.slug ?? ''}`.toLowerCase().includes(query);
    const matchesSource = sourceFilter === 'all' || tool.source === sourceFilter;
    return matchesQuery && matchesSource;
  });

  const sections: ToolSection[] = groups
    .map((group) => ({
      id: group.id,
      title: group.name,
      description: group.description,
      items: filtered.filter((tool) => tool.groupId === group.id || tool.group?.id === group.id),
    }))
    .filter((section) => section.items.length > 0);

  const groupedIds = new Set(sections.flatMap((section) => section.items.map((tool) => tool.id)));
  const ungrouped = filtered.filter((tool) => !groupedIds.has(tool.id));
  if (ungrouped.length > 0) sections.push({ id: 'ungrouped', title: 'Sem grupo', items: ungrouped });
  return sections;
}
