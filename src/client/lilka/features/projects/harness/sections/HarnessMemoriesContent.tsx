import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MemoryExplainerCard } from '@/client/lilka/features/memories/components/MemoryExplainerCard';
import { MemoryInjectionPreview } from '@/client/lilka/features/memories/components/MemoryInjectionPreview';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { MemoryTriggerInfoCard } from '@/client/lilka/features/memories/components/MemoryTriggerInfoCard';
import { t as uiText } from '@/client/lilka/i18n';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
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
      label: uiText('projects.syncing.local.copy.08bd59'),
      detail: uiText('projects.sending.or.receiving.harness.changes.from.the.team.server.fb8d12'),
      color: 'var(--lk-accent)',
      bgColor: 'color-mix(in oklab, var(--lk-accent) 12%, transparent)',
    };
  }
  if (isDirty) {
    return {
      label: uiText('projects.pending.local.changes.9577e7'),
      detail: uiText('projects.some.harness.changes.have.not.been.sent.to.the.3cb5c5'),
      color: 'var(--lk-warn)',
      bgColor: 'color-mix(in oklab, var(--lk-warn) 12%, transparent)',
    };
  }
  return {
    label: uiText('projects.sync.is.up.to.date.78e99c'),
    detail: uiText('projects.the.local.harness.copy.is.up.to.date.memory.e0685a'),
    color: 'var(--lk-ok)',
    bgColor: 'color-mix(in oklab, var(--lk-ok) 12%, transparent)',
  };
}

/**
 * Inner content for the Memories harness section.
 * Renders sync status, memory content, and memory management directly.
 */
export function HarnessMemoriesContent() {
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const { phase, isDirty, isSyncing } = useProjectSync(projectId, { pullOnMount: false });

  const syncVisual = getSyncVisual(phase, isDirty, isSyncing);
  const showSyncButton = isDirty && phase !== 'pushing' && phase !== 'pulling';

  return (
    <>
      {(isDirty || isSyncing || phase === 'pushing' || phase === 'pulling') && (
        <div style={{ ...harnessSyncBarStyle, borderColor: `color-mix(in oklab, ${syncVisual.color} 30%, var(--lk-border))` }}>
          <div style={{ ...syncIconStyle, background: syncVisual.bgColor }}>
            <Icon name="Refresh" size="sm" style={{ color: syncVisual.color }} />
          </div>
          <div style={statusBarContentStyle}>
            <span style={{ ...syncLabelStyle, color: syncVisual.color }}>{syncVisual.label}</span>
            <span style={syncDetailStyle}>{syncVisual.detail}</span>
          </div>
          {showSyncButton && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => projectSyncOrchestrator.schedulePush(projectId)}
              aria-label={uiText('components.sync.harness.now.261918')}
            >
              {uiText('components.sync.now.751d61')}
            </Button>
          )}
        </div>
      )}

      <MemoryTriggerInfoCard />
      <MemoryExplainerCard compact focus="project" />
      <MemoryInjectionPreview projectId={projectId} title={uiText('projects.what.agents.receive.in.this.project.60f59e')} />
      <MemoryScopeDetail scopeType={MemoryScopeType.PROJECT} scopeId={projectId} ready={Boolean(projectId)} showInjectionPreview={false} />
    </>
  );
}
