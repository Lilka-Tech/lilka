import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Text } from '@/client/lilka/components/ui/text';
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

const _headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 14px 8px',
  gap: 8,
  flexShrink: 0,
};

const _headerTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const _searchWrapStyle: CSSProperties = {
  padding: '0 14px 10px',
  flexShrink: 0,
};

const _searchInputStyle: CSSProperties = {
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

const _searchIconStyle: CSSProperties = {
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
  padding: '8px 8px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const itemStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 7,
  padding: '8px 10px',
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
  fontSize: 12.5,
  fontWeight: 500,
  lineHeight: 1.3,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

const countBadgeStyle: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg-2)',
  borderRadius: 999,
  padding: '1px 6px',
  flexShrink: 0,
};

interface HarnessSectionExplorerProps {
  activeCategory: HarnessCategory;
  activeSectionId: string | null;
  onSelectSection: (section: HarnessSectionDef) => void;
}

export function HarnessSectionExplorer({ activeCategory, activeSectionId, onSelectSection }: HarnessSectionExplorerProps) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const { conversations } = useProjectConversations(projectId);
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const agenciesQuery = trpc.lineRouter.queryLinesByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    { metadataOnly: true, projectId, includeGlobal: false, includeReadOnly: true },
    { enabled: Boolean(projectId), staleTime: 10_000 },
  );
  const hookPacksQuery = trpc.hookConfigurationRouter.listDotAgentsHookPacks.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });

  const categoryConfig = HARNESS_CATEGORIES.find((c) => c.id === activeCategory) ?? HARNESS_CATEGORIES[0];
  const allSections = getSectionsForCategory(activeCategory);

  const sections = useMemo(() => {
    return allSections;
  }, [allSections]);

  const counts = useMemo(() => {
    const projectAgents = (agentsQuery.data ?? []).filter((a) => a.type !== 'system').length;
    const projectAgencies = (agenciesQuery.data ?? []).length;
    return {
      agents: projectAgents || (scope?.linkedAgents?.length ?? 0),
      lines: projectAgencies || (scope?.linkedAgencies?.length ?? 0),
      conversations: conversations.length,
      commands: commandsQuery.data?.length ?? 0,
      recordings: recordingsQuery.data?.length ?? 0,
      skills: skillsQuery.data?.length ?? 0,
      hooks: hookPacksQuery.data?.packs.length ?? 0,
    } as Record<string, number>;
  }, [
    scope?.linkedAgents?.length,
    scope?.linkedAgencies?.length,
    conversations.length,
    commandsQuery.data?.length,
    recordingsQuery.data?.length,
    skillsQuery.data?.length,
    hookPacksQuery.data?.packs.length,
    agentsQuery.data,
    agenciesQuery.data,
  ]);

  return (
    <aside
      style={{ ...explorerStyle, display: undefined, width: undefined, minWidth: undefined, background: undefined }}
      className={styles.explorer}
      aria-label={uiText('projects.sections.of.01ac1a', { value0: categoryConfig.label })}
      data-harness-explorer
    >
      <div style={listStyle} role="group" aria-label={uiText('projects.section.list.7b817a', { value0: categoryConfig.label })}>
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
          <Text as="div" size={12} tone="muted" style={{ padding: 12, textAlign: 'center' }}>
            {uiText('projects.no.sections.found.410ac6')}
          </Text>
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
      aria-pressed={isActive}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ ...itemStyle, padding: undefined, border: undefined, background: undefined, boxShadow: undefined }}
      className={`${styles.sectionItem} ${isActive ? styles.sectionItemActive : ''}`}
    >
      <Icon name={section.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)', flexShrink: 0 }} />
      <span style={{ ...itemNameStyle, fontWeight: isActive ? 600 : 500 }}>{section.label}</span>
      {count !== undefined && count > 0 && <span style={countBadgeStyle}>{count}</span>}
    </button>
  );
}
