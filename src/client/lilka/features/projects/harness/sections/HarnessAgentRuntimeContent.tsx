import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { AgentRuntimeEditor } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeEditor';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { type AgentRuntimeProfileId, countRuntimeBehaviorOverrides } from '@/server/shared/types/agent-runtime-behavior';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import styles from './HarnessBehaviors.module.css';

function profileLabel(profile: AgentRuntimeProfileId | null | undefined): string {
  const id = profile ?? 'inherit';
  const key =
    `projects.behaviors.agentRuntime.profile.${id === 'generative-assistant' ? 'generative' : id === 'jev-operator' ? 'jev' : id === 'research-memory' ? 'research' : id === 'minimal-executor' ? 'minimal' : id}` as const;
  return uiText(key);
}

export function HarnessAgentRuntimeContent() {
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) });
  const agents = agentsQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bulkProfile, setBulkProfile] = useState<AgentRuntimeProfileId>('jev-operator');
  const bulkApply = trpc.agentRouter.bulkApplyAgentRuntimeProfile.useMutation({
    onSuccess: () => void agentsQuery.refetch(),
  });

  useEffect(() => {
    if (agents.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !agents.some((agent) => agent.id === selectedId)) {
      setSelectedId(agents[0]?.id ?? null);
    }
  }, [agents, selectedId]);

  const selected = useMemo(() => agents.find((agent) => agent.id === selectedId) ?? agents[0], [agents, selectedId]);

  if (!projectId) {
    return <p className={styles.navIntro}>{uiText('projects.select.a.project.in.harness.94a288')}</p>;
  }

  if (agentsQuery.isLoading) {
    return <p className={styles.navIntro}>{uiText('workshop.loading.agent.405a28')}</p>;
  }

  if (agents.length === 0) {
    return (
      <EmptyState
        icon="Agents"
        title={uiText('projects.no.linked.agents.f40161')}
        description={uiText('projects.behaviors.agentRuntime.emptyHelp')}
        actions={[
          {
            label: uiText('projects.go.to.workshop.0f011c'),
            variant: 'primary',
            onClick: () => navigate(`/projects/${projectId}/harness/workshop/agents`),
          },
        ]}
      />
    );
  }

  const applyBulk = () => {
    if (!selectedId) return;
    bulkApply.mutate({
      projectId,
      agentIds: [selectedId],
      runtimeProfile: bulkProfile,
      runtimeBehaviorOverrides: null,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <p className={styles.agentRuntimeHero}>{uiText('projects.behaviors.agentRuntime.hero')}</p>
      <div className={styles.split} style={{ flex: 1 }}>
        <nav className={styles.nav} aria-label={uiText('projects.behaviors.agentRuntime.navLabel')}>
          <div className={styles.agentRuntimeTableHead} aria-hidden>
            <span>{uiText('projects.behaviors.agentRuntime.colAgent')}</span>
            <span>{uiText('projects.behaviors.agentRuntime.colProfile')}</span>
          </div>
          {agents.map((agent) => {
            const overrides = countRuntimeBehaviorOverrides(agent.runtimeProfile ?? 'inherit', agent.runtimeBehaviorOverrides);
            return (
              <button
                key={agent.id}
                type="button"
                className={`${styles.agentRuntimeRow} ${selected?.id === agent.id ? styles.navItemActive : ''}`}
                onClick={() => setSelectedId(agent.id)}
              >
                <span className={styles.navItemDot} aria-hidden />
                <span className={styles.agentRuntimeRowMain}>
                  <span className={styles.agentRuntimeRowName}>{agent.name}</span>
                  {overrides > 0 ? (
                    <span className={styles.agentRowMeta}>{uiText('projects.behaviors.agentRuntime.overridesCount', { count: overrides })}</span>
                  ) : null}
                </span>
                <span className={styles.runtimeChipMuted}>{profileLabel(agent.runtimeProfile ?? 'inherit')}</span>
              </button>
            );
          })}
          <div style={{ padding: '10px 12px', display: 'grid', gap: 8 }}>
            <select
              className="lk-select lk-control-compact"
              value={bulkProfile}
              onChange={(event) => setBulkProfile(event.target.value as AgentRuntimeProfileId)}
            >
              <option value="jev-operator">{uiText('projects.behaviors.agentRuntime.profile.jev')}</option>
              <option value="generative-assistant">{uiText('projects.behaviors.agentRuntime.profile.generative')}</option>
              <option value="research-memory">{uiText('projects.behaviors.agentRuntime.profile.research')}</option>
              <option value="minimal-executor">{uiText('projects.behaviors.agentRuntime.profile.minimal')}</option>
              <option value="inherit">{uiText('projects.behaviors.agentRuntime.profile.inherit')}</option>
            </select>
            <Button variant="ghost" size="sm" style={{ width: '100%' }} disabled={!selected || bulkApply.isPending} onClick={applyBulk}>
              {uiText('projects.behaviors.agentRuntime.applyProfileToSelected')}
            </Button>
          </div>
        </nav>
        <div className={styles.detail}>
          <div className={styles.detailInner}>{selected ? <AgentRuntimeEditor projectId={projectId} agent={selected as AgentResponse} /> : null}</div>
        </div>
      </div>
    </div>
  );
}
