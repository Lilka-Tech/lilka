import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import styles from './HarnessEditorial.module.css';
import { getSectionsForCategory, HARNESS_CATEGORIES, type HarnessCategory, type HarnessSectionDef } from './harness.types';

const explorerStyle: CSSProperties = {
  width: 280,
  minWidth: 240,
  maxWidth: 320,
  display: 'flex',
  flexDirection: 'column',
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
  flexShrink: 0,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 14px 8px',
  gap: 8,
  flexShrink: 0,
};

const headerTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const searchWrapStyle: CSSProperties = {
  padding: '0 14px 10px',
  flexShrink: 0,
};

const searchInputStyle: CSSProperties = {
  width: '100%',
  height: 30,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px 0 30px',
  fontSize: 12,
  boxSizing: 'border-box',
};

const searchIconStyle: CSSProperties = {
  position: 'absolute',
  left: 8,
  top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  color: 'var(--lk-fg-3)',
};

const listStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '0 8px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const itemStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: 'transparent',
  transition: 'background 0.1s, border-color 0.1s',
};

const _itemActiveStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-accent)',
  boxShadow: 'var(--lk-sh-1)',
};

const _itemHoverStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
};

const itemNameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.35,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

const countBadgeStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg-2)',
  borderRadius: 4,
  padding: '1px 5px',
  flexShrink: 0,
};

interface HarnessSectionExplorerProps {
  activeCategory: HarnessCategory;
  activeSectionId: string | null;
  onSelectSection: (section: HarnessSectionDef) => void;
}

export function HarnessSectionExplorer({ activeCategory, activeSectionId, onSelectSection }: HarnessSectionExplorerProps) {
  const [search, setSearch] = useState('');
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const { conversations } = useProjectConversations(projectId);
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    { projectId, includeGlobal: false, includeReadOnly: true },
    { enabled: Boolean(projectId), staleTime: 10_000 },
  );

  const categoryConfig = HARNESS_CATEGORIES.find((c) => c.id === activeCategory) ?? HARNESS_CATEGORIES[0];
  const allSections = getSectionsForCategory(activeCategory);

  const sections = useMemo(() => {
    if (!search.trim()) return allSections;
    const term = search.toLowerCase();
    return allSections.filter((s) => s.label.toLowerCase().includes(term));
  }, [allSections, search]);

  const counts = useMemo(() => {
    const linkedAgents = scope?.linkedAgents?.length ?? 0;
    const linkedAgencies = scope?.linkedAgencies?.length ?? 0;
    const workshopAgents = (agentsQuery.data ?? []).filter((a) => a.scopeProjectId === projectId).length;
    const workshopAgencies = (agenciesQuery.data ?? []).filter((a) => a.projectId === projectId).length;
    const workshopCommands = commandsQuery.data?.length ?? 0;
    return {
      agents: linkedAgents,
      agencies: linkedAgencies,
      conversations: conversations.length,
      commands: commandsQuery.data?.length ?? 0,
      recordings: recordingsQuery.data?.length ?? 0,
      skills: skillsQuery.data?.length ?? 0,
      'workshop-agents': workshopAgents,
      'workshop-agencies': workshopAgencies,
      'workshop-commands': workshopCommands,
    } as Record<string, number>;
  }, [
    scope?.linkedAgents?.length,
    scope?.linkedAgencies?.length,
    conversations.length,
    commandsQuery.data?.length,
    recordingsQuery.data?.length,
    skillsQuery.data?.length,
    agentsQuery.data,
    agenciesQuery.data,
    projectId,
  ]);

  return (
    <aside
      style={{ ...explorerStyle, display: undefined, width: undefined, minWidth: undefined, background: undefined }}
      className={styles.explorer}
      aria-label={uiText('projects.sections.of.01ac1a', { value0: categoryConfig.label })}
      data-harness-explorer
    >
      <div style={{ ...headerStyle, padding: undefined }} className={styles.explorerHeader}>
        <span style={headerTitleStyle}>
          <Icon name={categoryConfig.icon as IconName} size="sm" />
          {categoryConfig.label}
        </span>
      </div>

      <div style={searchWrapStyle}>
        <div style={{ position: 'relative' }}>
          <span style={searchIconStyle}>
            <Icon name="Search" size="sm" />
          </span>
          <input
            type="text"
            placeholder={uiText('projects.search.sections.0c3fb1')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...searchInputStyle, height: undefined, background: undefined }}
            className={styles.explorerSearch}
            aria-label={uiText('projects.search.sections.27412b')}
          />
        </div>
      </div>

      <div style={listStyle} role="listbox" aria-label={uiText('projects.section.list.7b817a', { value0: categoryConfig.label })}>
        {sections.map((section) => (
          <SectionListItem
            key={section.id}
            section={section}
            isActive={section.id === activeSectionId}
            count={counts[section.id]}
            onSelect={() => onSelectSection(section)}
          />
        ))}
        {sections.length === 0 && (
          <div style={{ padding: 12, fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center' }}>{uiText('projects.no.sections.found.410ac6')}</div>
        )}
      </div>
    </aside>
  );
}

function SectionListItem({ section, isActive, count, onSelect }: { section: HarnessSectionDef; isActive: boolean; count?: number; onSelect: () => void }) {
  const [_hovered, setHovered] = useState(false);

  return (
    <button
      type="button"
      role="option"
      aria-selected={isActive}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ ...itemStyle, padding: undefined, border: undefined, background: undefined, boxShadow: undefined }}
      className={`${styles.sectionItem} ${isActive ? styles.sectionItemActive : ''}`}
    >
      <Icon name={section.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)', flexShrink: 0 }} />
      <span style={itemNameStyle}>{section.label}</span>
      {count !== undefined && count > 0 && <span style={countBadgeStyle}>{count}</span>}
    </button>
  );
}
