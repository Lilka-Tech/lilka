import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectAgenciesPath, projectHarnessPath, readLastActiveProjectId } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { useMemoryAutomationInfo } from '../hooks/useMemoryAutomationInfo';
import { MEMORY_EXTRACTION_AGENCY_NAME, MEMORY_MANAGER_AGENT_NAME, memoryCardStyle, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';

function InfoTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--lk-divider)', background: 'var(--lk-bg-2)' }}>
      <div style={memoryLabelStyle}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginTop: 6, lineHeight: 1.35 }}>{value}</div>
      {hint ? <div style={{ fontSize: 11, color: 'var(--lk-fg-4)', marginTop: 4, lineHeight: 1.4 }}>{hint}</div> : null}
    </div>
  );
}

function extractionStatusLabel(status?: MemoryExtractionStatus): string {
  if (status === MemoryExtractionStatus.RUNNING) return 'Extraindo agora';
  if (status === MemoryExtractionStatus.COMPLETED) return 'Memória atualizada';
  if (status === MemoryExtractionStatus.SKIPPED) return 'Sem mudança durável';
  if (status === MemoryExtractionStatus.FAILED) return 'Falhou';
  return 'Aguardando conversa';
}

export function MemoryTriggerInfoCard() {
  const navigate = useNavigate();
  const activeProject = useOptionalActiveProject();
  const automation = useMemoryAutomationInfo();
  const retryVisible = automation.pendingCount > 0 || automation.failedCount > 0;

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
    <div style={memoryCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
        <Icon name="Bolt" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={memorySectionTitleStyle}>Extração e consolidação</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
            Ao concluir uma conversa ou tarefa do projeto, o Lilka executa a extração em segundo plano. A agência de sistema{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{MEMORY_EXTRACTION_AGENCY_NAME}</strong>, com o agente{' '}
            <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{MEMORY_MANAGER_AGENT_NAME}</strong>, faz a reconciliação diária caso alguma execução
            automática não tenha sido processada.
          </p>
        </div>
      </div>

      {automation.isLoading ? <InlineStatus compact>Carregando trigger da agência…</InlineStatus> : null}
      {automation.isError ? <InlineStatus tone="error">Não foi possível carregar o trigger de memória.</InlineStatus> : null}

      {!automation.isLoading && !automation.isError ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <InfoTile
              label="Agente"
              value={automation.agent?.name ?? MEMORY_MANAGER_AGENT_NAME}
              hint={automation.agent ? 'Agente de sistema seedado' : 'Aguardando seed no servidor'}
            />
            <InfoTile
              label="Extração automática"
              value={automation.runningCount > 0 ? `${automation.runningCount} em execução` : `${automation.pendingCount} pendente(s)`}
              hint={`${automation.conversationCount} conversa(s) observada(s) neste projeto`}
            />
            <InfoTile
              label="Última extração"
              value={extractionStatusLabel(automation.latestExtraction?.memoryExtractionStatus)}
              hint={
                automation.latestExtraction?.memoryExtractionAttemptedAt
                  ? `${new Date(automation.latestExtraction.memoryExtractionAttemptedAt).toLocaleString()} · política ${automation.latestExtraction.memoryExtractionPolicyVersion ?? 'não informada'}`
                  : 'Ainda não houve tentativa neste projeto'
              }
            />
            <InfoTile
              label="Falhas"
              value={automation.failedCount > 0 ? `${automation.failedCount} requer atenção` : 'Nenhuma'}
              hint={automation.latestError ?? 'Erros ficam registrados por conversa'}
            />
            <InfoTile
              label="Reconciliação diária"
              value={automation.cronTrigger ? (automation.triggerActive ? 'Ativa' : 'Pausada') : 'Ausente'}
              hint={automation.cronSummary ?? automation.cronExpression ?? 'Trigger não configurado'}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {retryVisible ? (
              <Button size="sm" variant="primary" disabled={automation.retrying} onClick={() => void automation.retryPending()}>
                <Icon name="Refresh" size="sm" />
                {automation.retrying ? 'Agendando…' : 'Reprocessar pendentes'}
              </Button>
            ) : null}
            <Button size="sm" variant="primary" onClick={openTriggers}>
              <Icon name="Bolt" size="sm" />
              Abrir Triggers
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate(activeProject?.projectId ? projectAgenciesPath(activeProject.projectId) : '/projects')}>
              <Icon name="Agency" size="sm" />
              Ver agências
            </Button>
          </div>
          {automation.retryError ? <InlineStatus tone="error">Não foi possível agendar: {automation.retryError}</InlineStatus> : null}
        </>
      ) : null}
    </div>
  );
}
