import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MemoryExplainerCard } from '@/client/lilka/features/memories/components/MemoryExplainerCard';
import { MemoryInjectionPreview } from '@/client/lilka/features/memories/components/MemoryInjectionPreview';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { HarnessSection } from '../../components/HarnessSection';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessSyncBarStyle } from '../../harnessUiShared';
import { projectSyncOrchestrator } from '../../sync/ProjectSyncOrchestrator';
import { useProjectSync } from '../../sync/useProjectSync';

const syncIconStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 22,
  height: 22,
  borderRadius: 6,
};

const syncLabelStyle: CSSProperties = {
  flex: 1,
  fontSize: 12,
  fontWeight: 600,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

type SyncVisual = {
  label: string;
  color: string;
  bgColor: string;
};

function getSyncVisual(phase: string, isDirty: boolean, isSyncing: boolean): SyncVisual {
  if (isSyncing || phase === 'pushing' || phase === 'pulling') {
    return {
      label: 'Sincronizando...',
      color: 'var(--lk-accent)',
      bgColor: 'color-mix(in oklab, var(--lk-accent) 12%, transparent)',
    };
  }
  if (isDirty) {
    return {
      label: 'Alterações locais pendentes',
      color: 'var(--lk-warn)',
      bgColor: 'color-mix(in oklab, var(--lk-warn) 12%, transparent)',
    };
  }
  return {
    label: 'Memórias sincronizadas',
    color: 'var(--lk-ok)',
    bgColor: 'color-mix(in oklab, var(--lk-ok) 12%, transparent)',
  };
}

export function ProjectMemoriesSection() {
  const { projectId } = useActiveProject();
  const { phase, isDirty, isSyncing } = useProjectSync(projectId, { pullOnMount: false });

  const visual = getSyncVisual(phase, isDirty, isSyncing);
  const showSyncButton = isDirty && phase !== 'pushing' && phase !== 'pulling';

  return (
    <HarnessSection
      id="harness-memories"
      icon="DB"
      title="Memórias"
      description="Memórias de escopo de projeto injetadas quando agentes trabalham neste workspace."
    >
      <div style={{ ...harnessSyncBarStyle, borderColor: `color-mix(in oklab, ${visual.color} 30%, var(--lk-border))` }}>
        <div style={{ ...syncIconStyle, background: visual.bgColor }}>
          <Icon name="Refresh" size="sm" style={{ color: visual.color }} />
        </div>
        <span style={{ ...syncLabelStyle, color: visual.color }}>{visual.label}</span>
        {showSyncButton && (
          <Button variant="ghost" size="sm" onClick={() => projectSyncOrchestrator.schedulePush(projectId)} aria-label="Sincronizar memórias agora">
            Sincronizar agora
          </Button>
        )}
      </div>

      <MemoryExplainerCard compact focus="project" />
      <MemoryInjectionPreview projectId={projectId} title="O que os agentes recebem neste projeto" />
      <MemoryScopeDetail scopeType={MemoryScopeType.PROJECT} scopeId={projectId} ready={Boolean(projectId)} showInjectionPreview={false} />
    </HarnessSection>
  );
}
