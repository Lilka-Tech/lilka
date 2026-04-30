import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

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
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  padding: '14px 20px',
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 16,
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
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const sectionStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-1)',
  overflow: 'hidden',
};

const sectionHeaderStyle: CSSProperties = {
  padding: '12px 14px',
  borderBottom: '1px solid var(--lk-divider)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const cardGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
  gap: 12,
  padding: 14,
};

const toolCardStyle: CSSProperties = {
  minWidth: 0,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

export function ToolsView() {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const toolsQuery = trpc.toolRouter.queryTools.useQuery();
  const groupsQuery = trpc.toolGroupRouter.queryToolGroups.useQuery();

  const tools = (toolsQuery.data ?? []) as ToolItem[];
  const groups = (groupsQuery.data ?? []) as ToolGroupItem[];
  const sourceOptions = useMemo(() => ['all', ...Array.from(new Set(tools.map((tool) => tool.source).filter(Boolean))).sort()], [tools]);
  const sections = useMemo(() => groupTools(tools, groups, search, sourceFilter), [groups, search, sourceFilter, tools]);
  const visibleCount = sections.reduce((sum, section) => sum + section.items.length, 0);

  return (
    <div style={rootStyle}>
      <div style={headerStyle}>
        <div style={{ minWidth: 220, maxWidth: 620 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Icon name="Tool" size="md" style={{ color: 'var(--lk-accent)' }} />
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>Tools</h1>
            <Chip className="lk-mono">{visibleCount}</Chip>
          </div>
          <p style={{ margin: '5px 0 0', color: 'var(--lk-fg-3)', fontSize: 12.5, lineHeight: 1.45 }}>
            Ferramentas executáveis que agentes podem invocar durante uma execução.
          </p>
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
      </div>

      <div style={contentStyle}>
        {toolsQuery.isLoading || groupsQuery.isLoading ? <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando tools...</div> : null}
        {!toolsQuery.isLoading && sections.length === 0 ? (
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 13 }}>Nenhuma tool encontrada.</div>
        ) : (
          sections.map((section) => <ToolSectionView key={section.id} section={section} />)
        )}
      </div>
    </div>
  );
}

function ToolSectionView({ section }: { section: ToolSection }) {
  return (
    <section style={sectionStyle}>
      <div style={sectionHeaderStyle}>
        <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 650 }}>{section.title}</div>
          {section.description ? <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{section.description}</div> : null}
        </div>
        <Chip className="lk-mono">{section.items.length}</Chip>
      </div>
      <div style={cardGridStyle}>
        {section.items.map((tool) => (
          <article key={tool.id} style={toolCardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <div className="lk-mono" style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {tool.name}
              </div>
              <Chip tone={tool.isActive === false ? 'default' : 'ok'}>{tool.isActive === false ? 'inativa' : 'ativa'}</Chip>
            </div>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5, lineHeight: 1.45 }}>{tool.description}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' }}>
              <Chip className="lk-mono">{tool.source}</Chip>
              {tool.version ? <Chip className="lk-mono">v{tool.version}</Chip> : null}
              {tool.parametersSchema ? <Chip>schema</Chip> : null}
            </div>
          </article>
        ))}
      </div>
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
