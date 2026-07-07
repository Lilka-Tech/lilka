import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MemoryExplainerCard } from '@/client/lilka/features/memories/components/MemoryExplainerCard';
import { MemoryInjectionPreview } from '@/client/lilka/features/memories/components/MemoryInjectionPreview';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { memoryScrollStyle } from '@/client/lilka/features/memories/memoryUiShared';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { projectSyncOrchestrator } from '../../sync/ProjectSyncOrchestrator';
import { useProjectSync } from '../../sync/useProjectSync';

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

const syncBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  minHeight: 40,
};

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
    <div style={sectionStyle}>
      <div style={{ ...syncBarStyle, borderColor: `color-mix(in oklab, ${visual.color} 30%, var(--lk-border))` }}>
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

      <div style={memoryScrollStyle}>
        <MemoryExplainerCard compact focus="project" />
        <MemoryInjectionPreview projectId={projectId} title="O que os agentes recebem neste projeto" />
        <MemoryScopeDetail scopeType={MemoryScopeType.PROJECT} scopeId={projectId} ready showInjectionPreview={false} />
      </div>
    </div>
  );
}
