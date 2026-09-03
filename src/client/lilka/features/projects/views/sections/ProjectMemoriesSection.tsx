import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { MemoryExplainerCard } from '@/client/lilka/features/memories/components/MemoryExplainerCard';
import { MemoryInjectionPreview } from '@/client/lilka/features/memories/components/MemoryInjectionPreview';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { MemoryTriggerInfoCard } from '@/client/lilka/features/memories/components/MemoryTriggerInfoCard';
import { describeMemoryContentSummary } from '@/client/lilka/features/memories/memoryUiShared';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { HarnessSection } from '../../components/HarnessSection';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessSyncBarStyle } from '../../harnessUiShared';
import { projectHarnessPath, projectWorkspacePath } from '../../projectWorkspaceStorage';
import { projectSyncOrchestrator } from '../../sync/ProjectSyncOrchestrator';
import { useProjectSync } from '../../sync/useProjectSync';

const syncIconStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 22,
  height: 22,
  borderRadius: 6,
  flexShrink: 0,
};

const syncLabelStyle: CSSProperties = {
  flex: 1,
  fontSize: 12,
  fontWeight: 600,
  minWidth: 0,
};

const syncDetailStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-4)',
  lineHeight: 1.4,
  marginTop: 2,
};

const statusBarContentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 0,
  flex: 1,
  minWidth: 0,
};

type SyncVisual = {
  label: string;
  detail: string;
  color: string;
  bgColor: string;
};

function getSyncVisual(phase: string, isDirty: boolean, isSyncing: boolean): SyncVisual {
  if (isSyncing || phase === 'pushing' || phase === 'pulling') {
    return {
      label: 'Sincronizando cópia local…',
      detail: 'Enviando ou recebendo alterações do harness com o servidor da equipe.',
      color: 'var(--lk-accent)',
      bgColor: 'color-mix(in oklab, var(--lk-accent) 12%, transparent)',
    };
  }
  if (isDirty) {
    return {
      label: 'Alterações locais pendentes',
      detail: 'Há mudanças de harness ou memórias ainda não enviadas para a equipe.',
      color: 'var(--lk-warn)',
      bgColor: 'color-mix(in oklab, var(--lk-warn) 12%, transparent)',
    };
  }
  return {
    label: 'Sincronização em dia',
    detail: 'A cópia local está alinhada com o servidor. Isso não indica se já há memórias registradas.',
    color: 'var(--lk-ok)',
    bgColor: 'color-mix(in oklab, var(--lk-ok) 12%, transparent)',
  };
}

export function ProjectMemoriesSection() {
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const { phase, isDirty, isSyncing } = useProjectSync(projectId, { pullOnMount: false });

  const profileQuery = trpc.memoryRouter.queryProfiles.useQuery(projectId ? { scopeType: MemoryScopeType.PROJECT, scopeId: projectId } : undefined, {
    enabled: Boolean(projectId),
  });
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery(
    projectId ? { scopeType: MemoryScopeType.PROJECT, scopeId: projectId, active: true } : { scopeType: MemoryScopeType.USER, active: true },
    { enabled: Boolean(projectId) },
  );

  const syncVisual = getSyncVisual(phase, isDirty, isSyncing);
  const contentVisual = describeMemoryContentSummary({
    loading: profileQuery.isLoading || memoriesQuery.isLoading,
    hasMainMemory: Boolean(profileQuery.data?.[0]?.content?.trim()),
    granularCount: memoriesQuery.data?.length ?? 0,
  });
  const showSyncButton = isDirty && phase !== 'pushing' && phase !== 'pulling';

  return (
    <HarnessSection
      id="harness-memories"
      icon="DB"
      title="Memórias"
      description="Memórias de escopo de projeto injetadas quando agentes trabalham neste workspace."
    >
      <div style={{ ...harnessSyncBarStyle, borderColor: `color-mix(in oklab, ${syncVisual.color} 30%, var(--lk-border))` }}>
        <div style={{ ...syncIconStyle, background: syncVisual.bgColor }}>
          <Icon name="Refresh" size="sm" style={{ color: syncVisual.color }} />
        </div>
        <div style={statusBarContentStyle}>
          <span style={{ ...syncLabelStyle, color: syncVisual.color }}>{syncVisual.label}</span>
          <span style={syncDetailStyle}>{syncVisual.detail}</span>
        </div>
        {showSyncButton && (
          <Button variant="ghost" size="sm" onClick={() => projectSyncOrchestrator.schedulePush(projectId)} aria-label="Sincronizar memórias agora">
            Sincronizar agora
          </Button>
        )}
      </div>

      <div style={{ ...harnessSyncBarStyle, borderColor: `color-mix(in oklab, ${contentVisual.color} 30%, var(--lk-border))` }}>
        <div style={{ ...syncIconStyle, background: contentVisual.bgColor }}>
          <Icon name="DB" size="sm" style={{ color: contentVisual.color }} />
        </div>
        <div style={statusBarContentStyle}>
          <span style={{ ...syncLabelStyle, color: contentVisual.color }}>{contentVisual.label}</span>
          <span style={syncDetailStyle}>{contentVisual.detail}</span>
        </div>
      </div>

      {contentVisual.isEmpty && projectId && (
        <EmptyState
          icon="DB"
          title="MemPalace vazio neste projeto"
          description="Ao concluir uma conversa ou tarefa, o Memory Manager analisa o histórico em segundo plano. Se houver conhecimento durável, ele cria ou atualiza a memória principal deste projeto."
          density="inline"
          role="note"
          actions={[
            { label: 'Iniciar conversa', variant: 'primary', onClick: () => navigate(projectWorkspacePath(projectId, 'broker')) },
            { label: 'Ver Triggers', variant: 'secondary', onClick: () => navigate(projectHarnessPath(projectId, { section: 'harness-triggers' })) },
          ]}
        />
      )}

      <MemoryTriggerInfoCard />
      <MemoryExplainerCard compact focus="project" />
      <MemoryInjectionPreview projectId={projectId} title="O que os agentes recebem neste projeto" />
      <MemoryScopeDetail scopeType={MemoryScopeType.PROJECT} scopeId={projectId} ready={Boolean(projectId)} showInjectionPreview={false} />
    </HarnessSection>
  );
}
