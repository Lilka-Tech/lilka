import type { CSSProperties } from 'react';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import {
  isTaskLiveStatus,
  latestRecordForStep,
  mapStepExecutionStatus,
  type StepExecutionRecord,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './TaskWorkflowSteps.module.css';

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
    <div className={styles.root}>
      {steps.map((step) => {
        const record = latestRecordForStep(task, step.stepId);
        const status = resolveStepOverviewStatus(task, step.stepId, record, currentStepId);
        const isCurrent = currentStepId === step.stepId;
        const isSelected = activeStepId === step.stepId;
        const isInteractive = Boolean(onSelectStep);
        const preview = record?.output ?? record?.input ?? null;

        const cardStyle: CSSProperties = {
          border: `1px solid ${isSelected ? 'var(--lk-accent)' : isCurrent ? 'color-mix(in oklab, var(--lk-run) 40%, var(--lk-border))' : 'var(--lk-border)'}`,
          background: isSelected ? 'var(--lk-accent-soft)' : isCurrent ? 'color-mix(in oklab, var(--lk-run) 6%, var(--lk-panel))' : 'var(--lk-panel)',
          boxShadow: isSelected ? '0 0 0 2px var(--lk-accent-ring)' : undefined,
          cursor: isInteractive ? 'pointer' : 'default',
        };

        const content = (
          <>
            <Inline gap={8} align="center">
              <div className={styles.stepText}>
                <div className={styles.stepName} title={step.stepName}>
                  {step.stepName}
                  {isCurrent && status !== 'done' ? uiText('components.stopped.here.e42dd9') : ''}
                </div>
                <div className={styles.stepAgent} title={step.agentName ?? uiText('chat.no.agent.8262a9')}>
                  {step.agentName ?? uiText('chat.no.agent.8262a9')}
                  {record?.attempt && record.attempt > 1 ? uiText('task-workflow.attempt.2863a4', { value0: record.attempt }) : ''}
                </div>
              </div>
              <span className={styles.statusWrap}>
                <StatusChip status={status} />
              </span>
            </Inline>
            {preview && (
              <div className={styles.preview} style={{ color: status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-2)' }}>
                {preview}
              </div>
            )}
          </>
        );

        return (
          <Inline key={step.stepId} gap={8} align="stretch" className={styles.stepRow}>
            <Stack align="center" className={styles.rail}>
              <span
                className={styles.dot}
                style={{
                  background: statusColor(status),
                  boxShadow: status === 'running' || isCurrent ? '0 0 0 4px var(--lk-run-soft)' : undefined,
                }}
              />
              <span className={styles.connector} />
            </Stack>
            {isInteractive ? (
              <button type="button" onClick={() => onSelectStep?.(step.stepId)} className={styles.card} style={cardStyle}>
                {content}
              </button>
            ) : (
              <div className={styles.card} style={cardStyle}>
                {content}
              </div>
            )}
          </Inline>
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
