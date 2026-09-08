import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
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
          <div style={memorySectionTitleStyle}>Extração e consolidação</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
            A extração só roda por execução manual ou trigger visível da agência{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{MEMORY_EXTRACTION_AGENCY_NAME}</strong>, com o agente{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{MEMORY_MANAGER_AGENT_NAME}</strong> e{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{INVESTIGATIVE_MEMORY_AGENT_NAME}</strong>. Não há captura automática, hooks ou
            reconciliação diária.
          </p>
        </div>
      </div>

      {automation.isLoading ? <InlineStatus compact>Carregando trigger da agência…</InlineStatus> : null}
      {automation.isError ? <InlineStatus tone="error">Não foi possível carregar o trigger de memória.</InlineStatus> : null}

      {!automation.isLoading && !automation.isError ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <InfoTile
              label="Memória operacional"
              value={automation.agent?.name ?? MEMORY_MANAGER_AGENT_NAME}
              hint={automation.agent ? 'Agente de sistema seedado' : 'Aguardando seed no servidor'}
            />
            <InfoTile
              label="Memória investigativa"
              value={automation.investigativeAgent?.name ?? INVESTIGATIVE_MEMORY_AGENT_NAME}
              hint={automation.investigativeAgent ? 'Agente de sistema seedado' : 'Aguardando seed no servidor'}
            />
            <InfoTile
              label="Triggers escolhidos pelo usuário"
              value={`${automation.activeTriggerCount} ativo(s)`}
              hint={`${automation.agencyTriggers.length} trigger(s) apontando para a agência neste projeto`}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <Button size="sm" variant="primary" onClick={openTriggers}>
              <Icon name="Bolt" size="sm" />
              Abrir Triggers
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate(activeProject?.projectId ? projectAgenciesPath(activeProject.projectId) : '/projects')}>
              <Icon name="Agency" size="sm" />
              Ver agências
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
