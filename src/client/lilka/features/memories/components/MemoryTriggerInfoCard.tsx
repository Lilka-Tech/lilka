import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import { useMemoryAutomationInfo } from '../hooks/useMemoryAutomationInfo';
import {
  INVESTIGATIVE_MEMORY_AGENT_NAME,
  MEMORY_EXTRACTION_AGENCY_NAME,
  MEMORY_MANAGER_AGENT_NAME,
  memoryCardStyle,
  memoryLabelStyle,
  memorySectionTitleStyle,
} from '../memoryUiShared';

function InfoTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--lk-divider)', background: 'var(--lk-bg-2)' }}>
      <div style={memoryLabelStyle}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginTop: 6, lineHeight: 1.35 }}>{value}</div>
      {hint ? <div style={{ fontSize: 11, color: 'var(--lk-fg-4)', marginTop: 4, lineHeight: 1.4 }}>{hint}</div> : null}
    </div>
  );
}

export function MemoryTriggerInfoCard() {
  const navigate = useNavigate();
  const activeProject = useOptionalActiveProject();
  const automation = useMemoryAutomationInfo();

  const openTriggers = () => {
    const projectId = activeProject?.projectId ?? readLastActiveProjectId();
    if (!projectId) {
      navigate('/projects');
      return;
    }
    navigate(
      projectHarnessPath(projectId, {
        section: 'harness-triggers',
        trigger: automation.agencyTriggers[0]?.id ?? null,
      }),
    );
  };

  return (
    <div style={memoryCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
        <Icon name="Bolt" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={memorySectionTitleStyle}>{uiText('memories.extraction.and.consolidation.8d6cc2')}</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
            {uiText('memories.extraction.runs.only.through.manual.execution.or.a.visible.9a3445')}{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{MEMORY_EXTRACTION_AGENCY_NAME}</strong>
            {uiText('improvements.with.the.agent.f68aa5')} <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{MEMORY_MANAGER_AGENT_NAME}</strong> e{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{INVESTIGATIVE_MEMORY_AGENT_NAME}</strong>
            {uiText('memories.there.is.no.automatic.capture.hooks.or.daily.reconciliation.c8206c')}
          </p>
        </div>
      </div>

      {automation.isLoading ? <InlineStatus compact>{uiText('improvements.loading.agency.trigger.d78460')}</InlineStatus> : null}
      {automation.isError ? <InlineStatus tone="error">{uiText('memories.could.not.load.the.memory.trigger.755b59')}</InlineStatus> : null}

      {!automation.isLoading && !automation.isError ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <InfoTile
              label={uiText('memories.operational.memory.b232e1')}
              value={automation.agent?.name ?? MEMORY_MANAGER_AGENT_NAME}
              hint={automation.agent ? uiText('improvements.seeded.system.agent.34832b') : uiText('components.waiting.for.server.seed.25531a')}
            />
            <InfoTile
              label={uiText('memories.investigative.memory.76e1f9')}
              value={automation.investigativeAgent?.name ?? INVESTIGATIVE_MEMORY_AGENT_NAME}
              hint={automation.investigativeAgent ? uiText('improvements.seeded.system.agent.34832b') : uiText('components.waiting.for.server.seed.25531a')}
            />
            <InfoTile
              label={uiText('memories.user.selected.triggers.5121ce')}
              value={uiText('memories.active.6b8bef', { value0: automation.activeTriggerCount })}
              hint={uiText('memories.trigger.s.targeting.this.agency.in.this.project.948b0c', { value0: automation.agencyTriggers.length })}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <Button size="sm" variant="primary" onClick={openTriggers}>
              <Icon name="Bolt" size="sm" />

              {uiText('improvements.open.triggers.09ecd7')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate(activeProject?.projectId ? projectAgenciesPath(activeProject.projectId) : '/projects')}>
              <Icon name="Agency" size="sm" />

              {uiText('improvements.view.agencies.873380')}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
