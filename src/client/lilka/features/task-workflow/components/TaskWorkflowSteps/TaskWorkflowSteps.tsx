import type { CSSProperties } from 'react';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import {
  isTaskLiveStatus,
  latestRecordForStep,
  mapStepExecutionStatus,
  type StepExecutionRecord,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { t as uiText } from '@/client/lilka/i18n';

export interface TaskWorkflowStepDefinition {
  stepId: string;
  stepName: string;
  agentName: string | null;
}

export interface TaskWorkflowStepsProps {
  task: TaskLike;
  steps: TaskWorkflowStepDefinition[];
  activeStepId?: string | null;
  currentStepId?: string | null;
  onSelectStep?: (stepId: string) => void;
}

export function TaskWorkflowSteps({ task, steps, activeStepId = null, currentStepId = null, onSelectStep }: TaskWorkflowStepsProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 }}>
      {steps.map((step) => {
        const record = latestRecordForStep(task, step.stepId);
        const status = resolveStepOverviewStatus(task, step.stepId, record, currentStepId);
        const isCurrent = currentStepId === step.stepId;
        const isSelected = activeStepId === step.stepId;
        const isInteractive = Boolean(onSelectStep);
        const preview = record?.output ?? record?.input ?? null;

        const cardStyle: CSSProperties = {
          flex: 1,
          minWidth: 0,
          border: `1px solid ${isSelected ? 'var(--lk-accent)' : isCurrent ? 'color-mix(in oklab, var(--lk-run) 40%, var(--lk-border))' : 'var(--lk-border)'}`,
          borderRadius: 8,
          background: isSelected ? 'var(--lk-accent-soft)' : isCurrent ? 'color-mix(in oklab, var(--lk-run) 6%, var(--lk-panel))' : 'var(--lk-panel)',
          boxShadow: isSelected ? '0 0 0 2px var(--lk-accent-ring)' : undefined,
          padding: 9,
          textAlign: 'left',
          cursor: isInteractive ? 'pointer' : 'default',
        };

        const content = (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={step.stepName}
                >
                  {step.stepName}
                  {isCurrent && status !== 'done' ? uiText('components.stopped.here.e42dd9') : ''}
                </div>
                <div
                  style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={step.agentName ?? uiText('chat.no.agent.8262a9')}
                >
                  {step.agentName ?? uiText('chat.no.agent.8262a9')}
                  {record?.attempt && record.attempt > 1 ? uiText('task-workflow.attempt.2863a4', { value0: record.attempt }) : ''}
                </div>
              </div>
              <span style={{ flexShrink: 0 }}>
                <StatusChip status={status} />
              </span>
            </div>
            {preview && (
              <div
                style={{
                  marginTop: 7,
                  fontSize: 11.5,
                  lineHeight: 1.45,
                  color: status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-2)',
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                  maxHeight: 120,
                  overflow: 'auto',
                }}
              >
                {preview}
              </div>
            )}
          </>
        );

        return (
          <div key={step.stepId} style={{ display: 'flex', gap: 8, minWidth: 0 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 2, flexShrink: 0 }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 999,
                  background: statusColor(status),
                  boxShadow: status === 'running' || isCurrent ? '0 0 0 4px var(--lk-run-soft)' : undefined,
                }}
              />
              <span style={{ width: 1, flex: 1, minHeight: 34, background: 'var(--lk-border)' }} />
            </div>
            {isInteractive ? (
              <button type="button" onClick={() => onSelectStep?.(step.stepId)} style={cardStyle}>
                {content}
              </button>
            ) : (
              <div style={cardStyle}>{content}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function resolveStepOverviewStatus(task: TaskLike, stepId: string, record: StepExecutionRecord | undefined, currentStepId: string | null): StatusKind {
  if (record) {
    const status = mapStepExecutionStatus(record.status);
    if (record.status === 'completed' && isTaskLiveStatus(task.status) && currentStepId === stepId) {
      return 'running';
    }
    return status;
  }

  const completed = new Set(task.completedStepIds ?? []);
  if (completed.has(stepId)) return 'done';

  if ((task.status === 'failed' || task.status === 'cancelled') && currentStepId === stepId) {
    return task.status === 'cancelled' ? 'cancelled' : 'error';
  }

  return 'queued';
}

function statusColor(status: StatusKind): string {
  if (status === 'done') return 'var(--lk-ok)';
  if (status === 'running') return 'var(--lk-run)';
  if (status === 'error') return 'var(--lk-err)';
  return 'var(--lk-fg-4)';
}
