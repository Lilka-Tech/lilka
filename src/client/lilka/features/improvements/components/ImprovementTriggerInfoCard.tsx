import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectHarnessPath, readLastActiveProjectId, scrollToHarnessSection } from '@/client/lilka/features/projects/projectWorkspaceStorage';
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
    if (activeProject?.projectId === projectId) {
      scrollToHarnessSection('harness-triggers');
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
          <div style={improvementSectionTitleStyle}>Agendamento Self Improvement</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
            A revisão automática não é configurada aqui. Ela roda pela agência de sistema{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{SELF_IMPROVEMENT_AGENCY_NAME}</strong>, com o agente{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{IMPROVEMENT_MANAGER_AGENT_NAME}</strong>, agendada como qualquer outro trigger no{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>Harness do projeto</strong>.
          </p>
        </div>
      </div>

      {automation.isLoading ? <InlineStatus compact>Carregando trigger da agência…</InlineStatus> : null}
      {automation.isError ? <InlineStatus tone="error">Não foi possível carregar o trigger de melhorias.</InlineStatus> : null}

      {!automation.isLoading && !automation.isError ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <InfoTile
              label="Agente"
              value={automation.agent?.name ?? IMPROVEMENT_MANAGER_AGENT_NAME}
              hint={automation.agent ? 'Agente de sistema seedado' : 'Aguardando seed no servidor'}
            />
            <InfoTile
              label="Agendamento"
              value={automation.cronSummary ?? 'Cron não configurado'}
              hint={automation.cronExpression ? `Expressão: ${automation.cronExpression}` : 'Configure no Harness do projeto'}
            />
            <InfoTile
              label="Status do trigger"
              value={automation.cronTrigger ? (automation.triggerActive ? 'Ativo' : 'Pausado') : 'Ausente'}
              hint={automation.agency ? `Agência ${automation.agency.emoji ?? '✨'} ${automation.agency.name}` : 'Agência não encontrada'}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <Button size="sm" variant="primary" onClick={openTriggers}>
              <Icon name="Bolt" size="sm" />
              Gerenciar no Harness
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate('/agencies')}>
              <Icon name="Agency" size="sm" />
              Ver agências
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
