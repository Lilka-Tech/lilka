import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BehaviorHooksSection } from '@/client/lilka/features/projects/harness/sections/BehaviorHooksSection';
import { HarnessAgentRuntimeContent } from '@/client/lilka/features/projects/harness/sections/HarnessAgentRuntimeContent';
import { SystemBehaviorDetailPanel } from '@/client/lilka/features/projects/harness/sections/SystemBehaviorDetailPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS } from '@/server/shared/types/runtime-context-behavior';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import styles from './HarnessBehaviors.module.css';

const CONTEXT_RUNTIME = [
  ['agent-controller', uiText('projects.runtimeContext.agentController')],
  ['memory-context', uiText('projects.runtimeContext.memoryContext')],
  ['knowledge-context', uiText('projects.runtimeContext.knowledgeContext')],
  ['context-filter', uiText('projects.runtimeContext.contextFilter')],
  ['tool-routing', uiText('projects.runtimeContext.toolRouting')],
  ['engine-denylist', uiText('projects.runtimeContext.engineDenylist')],
] as const;

const COGNITIVE_RUNTIME_TOOLS = COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS.map((key) => [key, uiText(`projects.runtimeContext.${key}`)] as const);

const INFRA_RUNTIME = [
  ['context-compression', uiText('components.context.compression.22aec2')],
  ['streaming-status', uiText('projects.activity.messages.41c9b8')],
] as const;

const AFTER_RUNTIME = [
  ['memory-extraction', uiText('projects.memory.extraction.running.label.a1c038')],
  ['conversation-title', uiText('projects.title.generation.e45d55')],
  ['self-improvement', uiText('components.self.improvement.schedule.2ee1fe')],
  ['chronicle', uiText('projects.harness.chronicles.a1b2dd')],
] as const;

type BehaviorKey =
  | (typeof CONTEXT_RUNTIME)[number][0]
  | (typeof COGNITIVE_RUNTIME_TOOLS)[number][0]
  | (typeof INFRA_RUNTIME)[number][0]
  | (typeof AFTER_RUNTIME)[number][0]
  | 'turn-enrichment-hooks';

type SystemBehaviorPanelKey = Exclude<BehaviorKey, 'turn-enrichment-hooks'>;

type BehaviorsLocationState = {
  tab?: 'project' | 'agents';
  selected?: BehaviorKey;
};

type HarnessBehaviorsContentProps = {
  headerActionsTarget?: HTMLElement | null;
};

type NavGroup = {
  label: string;
  items: readonly (readonly [BehaviorKey, string])[];
};

const NAV_GROUPS: NavGroup[] = [
  { label: uiText('projects.behaviors.phase.during'), items: CONTEXT_RUNTIME },
  { label: uiText('projects.behaviors.turnEnrichment.title'), items: [['turn-enrichment-hooks', uiText('projects.behaviors.turnEnrichment.title')]] },
  { label: uiText('projects.behaviors.cognitiveTools.title'), items: COGNITIVE_RUNTIME_TOOLS },
  { label: uiText('projects.behaviors.infraRuntime.title'), items: INFRA_RUNTIME },
  { label: uiText('projects.behaviors.phase.after'), items: AFTER_RUNTIME },
];

function behaviorHelp(key: BehaviorKey): string {
  switch (key) {
    case 'turn-enrichment-hooks':
      return uiText('projects.behaviors.turnEnrichment.help');
    case 'agent-controller':
    case 'memory-context':
    case 'knowledge-context':
    case 'context-filter':
    case 'tool-routing':
    case 'engine-denylist':
      return uiText('projects.runtimeContext.engineDenylist.help');
    default:
      if (COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS.includes(key as (typeof COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS)[number])) {
        return uiText(`projects.runtimeContext.${key}.help`);
      }
      return '';
  }
}

export function HarnessBehaviorsContent({ headerActionsTarget = null }: HarnessBehaviorsContentProps) {
  const { projectId } = useActiveProject();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = (location.state ?? {}) as BehaviorsLocationState;
  const [topTab, setTopTab] = useState<'project' | 'agents'>(routeState.tab ?? 'project');
  const [selected, setSelected] = useState<BehaviorKey>(routeState.selected ?? 'agent-controller');

  useEffect(() => {
    if (routeState.tab) setTopTab(routeState.tab);
    if (routeState.selected) setSelected(routeState.selected);
  }, [routeState.tab, routeState.selected]);

  const selectBehavior = (key: BehaviorKey) => {
    setSelected(key);
    navigate(location.pathname, { replace: true, state: { tab: 'project', selected: key } });
  };

  const projectPanel = (
    <div className={styles.split}>
      <nav className={styles.nav} aria-label={uiText('projects.behaviors.nav.projectLabel')}>
        <p className={styles.navIntro}>{uiText('projects.behaviors.nav.projectIntro')}</p>
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className={styles.navGroup}>
            <div className={styles.navGroupLabel}>{group.label}</div>
            {group.items.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`${styles.navItem} ${selected === key ? styles.navItemActive : ''}`}
                onClick={() => selectBehavior(key)}
              >
                <span className={styles.navItemDot} aria-hidden />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <ProjectBehaviorsDetail projectId={projectId} selected={selected} headerActionsTarget={headerActionsTarget} />
    </div>
  );

  return (
    <div className={styles.shell}>
      <div className={styles.tabBar} role="tablist" aria-label={uiText('projects.behaviors.tabs.label')}>
        <button
          type="button"
          role="tab"
          aria-selected={topTab === 'project'}
          className={`${styles.tab} ${topTab === 'project' ? styles.tabActive : ''}`}
          onClick={() => setTopTab('project')}
        >
          {uiText('projects.behaviors.tabs.project')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={topTab === 'agents'}
          className={`${styles.tab} ${topTab === 'agents' ? styles.tabActive : ''}`}
          onClick={() => setTopTab('agents')}
        >
          {uiText('projects.behaviors.tabs.agents')}
        </button>
      </div>
      {topTab === 'project' ? projectPanel : <HarnessAgentRuntimeContent />}
    </div>
  );
}

function ProjectBehaviorsDetail({
  projectId,
  selected,
  headerActionsTarget,
}: {
  projectId: string | null;
  selected: BehaviorKey;
  headerActionsTarget?: HTMLElement | null;
}) {
  const title = useMemo(() => {
    for (const group of NAV_GROUPS) {
      const match = group.items.find(([key]) => key === selected);
      if (match) return match[1];
    }
    return selected;
  }, [selected]);

  const help = behaviorHelp(selected);

  return (
    <div className={styles.detail}>
      <div className={styles.detailInner}>
        <header style={{ display: 'grid', gap: 6 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{title}</h2>
          {help ? <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--lk-fg-3)', maxWidth: '72ch' }}>{help}</p> : null}
        </header>
        {selected === 'turn-enrichment-hooks' && projectId ? (
          <BehaviorHooksSection projectId={projectId} behaviorKey="turn-enrichment" layout="split" />
        ) : (
          <SystemBehaviorDetailPanel behaviorKey={selected as SystemBehaviorPanelKey} fixedProjectId={projectId} headerActionsTarget={headerActionsTarget} />
        )}
      </div>
    </div>
  );
}
