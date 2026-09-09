import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import { useImprovementAutomationInfo } from '../hooks/useImprovementAutomationInfo';
import {
  IMPROVEMENT_MANAGER_AGENT_NAME,
  improvementCardStyle,
  improvementLabelStyle,
  improvementSectionTitleStyle,
  SELF_IMPROVEMENT_AGENCY_NAME,
} from '../improvementUiShared';

function InfoTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--lk-divider)', background: 'var(--lk-bg-2)' }}>
      <div style={improvementLabelStyle}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginTop: 6, lineHeight: 1.35 }}>{value}</div>
      {hint ? <div style={{ fontSize: 11, color: 'var(--lk-fg-4)', marginTop: 4, lineHeight: 1.4 }}>{hint}</div> : null}
    </div>
  );
}

export function ImprovementTriggerInfoCard() {
  const navigate = useNavigate();
  const activeProject = useOptionalActiveProject();
  const automation = useImprovementAutomationInfo();

  const openTriggers = () => {
    const projectId = activeProject?.projectId ?? readLastActiveProjectId();
    if (!projectId) {
      navigate('/projects');
      return;
    }
    navigate(
      projectHarnessPath(projectId, {
        section: 'harness-triggers',
        trigger: automation.cronTrigger?.id ?? null,
      }),
    );
  };

  return (
    <div style={improvementCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
        <Icon name="Bolt" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={improvementSectionTitleStyle}>{uiText('components.self.improvement.schedule.2ee1fe')}</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
            {uiText('improvements.automatic.review.is.not.configured.here.it.runs.through.ae2aff')}{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{SELF_IMPROVEMENT_AGENCY_NAME}</strong>
            {uiText('improvements.with.the.agent.f68aa5')}{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{IMPROVEMENT_MANAGER_AGENT_NAME}</strong>
            {uiText('components.scheduled.like.any.other.trigger.in.a7ba8e')}{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{uiText('improvements.project.harness.98c495')}</strong>.
          </p>
        </div>
      </div>

      {automation.isLoading ? <InlineStatus compact>{uiText('improvements.loading.agency.trigger.d78460')}</InlineStatus> : null}
      {automation.isError ? <InlineStatus tone="error">{uiText('improvements.could.not.load.the.improvement.trigger.648211')}</InlineStatus> : null}

      {!automation.isLoading && !automation.isError ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <InfoTile
              label={uiText('components.agent.354b2d')}
              value={automation.agent?.name ?? IMPROVEMENT_MANAGER_AGENT_NAME}
              hint={automation.agent ? uiText('improvements.seeded.system.agent.34832b') : uiText('components.waiting.for.server.seed.25531a')}
            />
            <InfoTile
              label={uiText('components.schedule.433dad')}
              value={automation.cronSummary ?? uiText('improvements.cron.not.configured.b97159')}
              hint={
                automation.cronExpression
                  ? uiText('improvements.expression.439f4d', { value0: automation.cronExpression })
                  : uiText('improvements.configure.in.the.project.harness.280e23')
              }
            />
            <InfoTile
              label={uiText('components.trigger.status.6750d3')}
              value={
                automation.cronTrigger
                  ? automation.triggerActive
                    ? uiText('components.active.8263fd')
                    : uiText('components.paused.7f7e6f')
                  : uiText('components.missing.84a2c2')
              }
              hint={automation.agency ? uiText('improvements.agency.63d2a9', { value0: automation.agency.name }) : uiText('console.agency.not.found.e924a6')}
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
