import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Text } from '@/client/lilka/components/ui/text';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { collectWorkBrowserBookmarkEntries, readWorkBrowserFavorites, subscribeWorkBrowserFavorites } from '../views/browser/workBrowserFavoritesStorage';
import styles from './HarnessEditorial.module.css';
import { getSectionsForCategory, HARNESS_CATEGORIES, HARNESS_SIDEBAR_GROUPS, type HarnessCategory, type HarnessSectionDef } from './harness.types';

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

const listStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '8px 8px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const footerStyle: CSSProperties = {
  flexShrink: 0,
  borderTop: '1px solid var(--lk-border)',
  padding: '8px',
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
  fontVariantNumeric: 'tabular-nums',
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg-2)',
  borderRadius: 999,
  padding: '1px 6px',
  flexShrink: 0,
};

const emptyCountBadgeStyle: CSSProperties = {
  ...countBadgeStyle,
  color: 'var(--lk-fg-4)',
  opacity: 0.78,
};

type MemoryTreeEntryLike = {
  kind?: 'directory' | 'file';
  isDirectory?: boolean;
  children?: MemoryTreeEntryLike[];
};

function countMemoryFiles(entries: readonly MemoryTreeEntryLike[] | undefined): number {
  if (!entries || entries.length === 0) return 0;
  let total = 0;
  for (const entry of entries) {
    const isDir = entry.kind === 'directory' || entry.isDirectory === true;
    if (isDir) {
      total += countMemoryFiles(entry.children);
    } else {
      total += 1;
    }
  }
  return total;
}

interface HarnessSectionExplorerProps {
  activeCategory: HarnessCategory;
  activeSectionId: string | null;
  onSelectSection: (section: HarnessSectionDef) => void;
}

const NOOP_GLOBAL_AGENTS_QUERY = () => ({ data: undefined as undefined | Array<{ id: string; type?: string }> });

export function HarnessSectionExplorer({ activeCategory, activeSectionId, onSelectSection }: HarnessSectionExplorerProps) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const { conversations } = useProjectConversations(projectId);
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const useGlobalAgentsQuery = trpc.agentRouter.queryAgents?.useQuery ?? NOOP_GLOBAL_AGENTS_QUERY;
  const globalAgentsQuery = useGlobalAgentsQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.lineRouter.queryLinesByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const memoriesQuery = trpc.memoryRouter.listMemoryDirectoryTree.useQuery({ scope: 'project', projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const recordingsQuery = trpc.recordingRouter.listByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    {
      metadataOnly: true,
      projectId,
      includeGlobal: false,
      includeReadOnly: true,
    },
    { enabled: Boolean(projectId), staleTime: 10_000 },
  );
  const hookPacksQuery = trpc.hookConfigurationRouter.listDotAgentsHookPacks.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const toolsQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId: projectId || null }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const knowledgeQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery({ projectId: projectId as never }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const secretsQuery = trpc.localSecretRouter.listUserProjectSecrets.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const evalsQuery = trpc.evalRouter.queryProposals.useQuery({ limit: 200, projectId }, { enabled: Boolean(projectId), staleTime: 15_000 });
  const evalSuitesQuery = trpc.evalRouter.listSuites.useQuery({ projectId, scope: 'all' }, { enabled: Boolean(projectId), staleTime: 15_000 });

  const [browserBookmarkCount, setBrowserBookmarkCount] = useState(() =>
    projectId ? collectWorkBrowserBookmarkEntries(readWorkBrowserFavorites(projectId).roots).length : 0,
  );
  useEffect(() => {
    if (!projectId) {
      setBrowserBookmarkCount(0);
      return;
    }
    setBrowserBookmarkCount(collectWorkBrowserBookmarkEntries(readWorkBrowserFavorites(projectId).roots).length);
    return subscribeWorkBrowserFavorites(projectId, (snapshot) => {
      setBrowserBookmarkCount(collectWorkBrowserBookmarkEntries(snapshot.roots).length);
    });
  }, [projectId]);

  const categoryConfig = HARNESS_CATEGORIES.find((c) => c.id === activeCategory) ?? HARNESS_CATEGORIES[0];
  const allSections = getSectionsForCategory(activeCategory);

  const { groupedSections, ungroupedSections, bottomSections } = useMemo(() => {
    const main: HarnessSectionDef[] = [];
    const bottom: HarnessSectionDef[] = [];
    for (const section of allSections) {
      if (section.placement === 'bottom') bottom.push(section);
      else main.push(section);
    }
    const groups = HARNESS_SIDEBAR_GROUPS.map((group) => ({
      ...group,
      sections: main.filter((section) => section.group === group.id),
    })).filter((group) => group.sections.length > 0);
    const assignedIds = new Set(groups.flatMap((group) => group.sections.map((section) => section.id)));
    const ungrouped = main.filter((section) => !assignedIds.has(section.id));
    return { groupedSections: groups, ungroupedSections: ungrouped, bottomSections: bottom };
  }, [allSections]);

  const counts = useMemo(() => {
    const projectAgentList = (agentsQuery.data ?? []).filter((a) => a.type !== 'system');
    const seenIds = new Set(projectAgentList.map((a) => a.id));
    const directAcpCount = (globalAgentsQuery.data ?? []).filter((a) => a.type === 'acp_direct' && !seenIds.has(a.id)).length;
    const projectAgents = projectAgentList.length + directAcpCount;
    const projectAgencies = (agenciesQuery.data ?? []).length;
    const memoryEntries = (memoriesQuery.data as { entries?: MemoryTreeEntryLike[] } | undefined)?.entries;
    return {
      agents: projectAgents || (scope?.linkedAgents?.length ?? 0),
      lines: projectAgencies || (scope?.linkedAgencies?.length ?? 0),
      tasks: tasksQuery.data?.length ?? 0,
      conversations: conversations.length,
      commands: commandsQuery.data?.length ?? 0,
      memories: countMemoryFiles(memoryEntries),
      skills: skillsQuery.data?.length ?? 0,
      hooks: hookPacksQuery.data?.packs.length ?? 0,
      tools: toolsQuery.data?.tools.length ?? 0,
      knowledge: knowledgeQuery.data?.length ?? 0,
      secrets: secretsQuery.data?.length ?? 0,
      recordings: recordingsQuery.data?.length ?? 0,
      triggers: triggersQuery.data?.length ?? 0,
      evals: (evalSuitesQuery.data?.length ?? 0) + (evalsQuery.data?.length ?? 0),
      browser: browserBookmarkCount,
    } as Record<string, number>;
  }, [
    scope?.linkedAgents?.length,
    scope?.linkedAgencies?.length,
    agentsQuery.data,
    globalAgentsQuery.data,
    agenciesQuery.data,
    tasksQuery.data?.length,
    conversations.length,
    commandsQuery.data?.length,
    memoriesQuery.data,
    skillsQuery.data?.length,
    hookPacksQuery.data?.packs.length,
    toolsQuery.data?.tools.length,
    knowledgeQuery.data?.length,
    secretsQuery.data?.length,
    recordingsQuery.data?.length,
    triggersQuery.data?.length,
    evalSuitesQuery.data?.length,
    evalsQuery.data?.length,
    browserBookmarkCount,
  ]);

  return (
    <aside
      style={{
        ...explorerStyle,
        display: undefined,
        width: undefined,
        minWidth: undefined,
        background: undefined,
      }}
      className={styles.explorer}
      aria-label={uiText('projects.sections.of.01ac1a', {
        value0: categoryConfig.label,
      })}
      data-harness-explorer
    >
      <div
        style={listStyle}
        role="group"
        aria-label={uiText('projects.section.list.7b817a', {
          value0: categoryConfig.label,
        })}
      >
        {groupedSections.map((group) => (
          <section key={group.id} className={styles.sidebarGroup} data-harness-sidebar-group={group.id} aria-label={group.label}>
            <div className={styles.sidebarGroupLabel}>{group.label}</div>
            {group.sections.map((section) => (
              <SectionListItem
                key={section.id}
                section={section}
                isActive={section.id === activeSectionId}
                count={counts[section.id]}
                onSelect={() => onSelectSection(section)}
              />
            ))}
          </section>
        ))}
        {ungroupedSections.map((section) => (
          <SectionListItem
            key={section.id}
            section={section}
            isActive={section.id === activeSectionId}
            count={counts[section.id]}
            onSelect={() => onSelectSection(section)}
          />
        ))}
        {groupedSections.length === 0 && ungroupedSections.length === 0 && bottomSections.length === 0 && (
          <Text as="div" size={12} tone="muted" style={{ padding: 12, textAlign: 'center' }}>
            {uiText('projects.no.sections.found.410ac6')}
          </Text>
        )}
      </div>

      {bottomSections.length > 0 ? (
        <div style={footerStyle} data-harness-explorer-footer="true">
          {bottomSections.map((section) => (
            <SectionListItem key={section.id} section={section} isActive={section.id === activeSectionId} onSelect={() => onSelectSection(section)} />
          ))}
        </div>
      ) : null}
    </aside>
  );
}

function SectionListItem({ section, isActive, count, onSelect }: { section: HarnessSectionDef; isActive: boolean; count?: number; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={onSelect}
      style={{
        ...itemStyle,
        padding: undefined,
        border: undefined,
        background: undefined,
        boxShadow: undefined,
      }}
      className={`${styles.sectionItem} ${isActive ? styles.sectionItemActive : ''}`}
    >
      <Icon
        name={section.icon as IconName}
        size="sm"
        style={{
          color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
          flexShrink: 0,
        }}
      />
      <span style={{ ...itemNameStyle, fontWeight: isActive ? 600 : 500 }}>{section.label}</span>
      {count !== undefined ? (
        <span style={count === 0 ? emptyCountBadgeStyle : countBadgeStyle} data-section-count={count}>
          {count}
        </span>
      ) : null}
    </button>
  );
}
