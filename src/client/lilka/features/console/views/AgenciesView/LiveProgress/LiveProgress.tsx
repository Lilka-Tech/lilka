import { useEffect, useRef } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import {
  buildLiveProgressLanes,
  type LiveProgressLane,
  type LiveProgressLine,
  type LiveProgressRecord,
  stringifyProgressPayload,
} from './LiveProgress.helpers';
import styles from './LiveProgress.module.css';

interface LiveProgressProps {
  lines: LiveProgressLine[];
  records: LiveProgressRecord[];
  status?: 'pending' | 'running' | 'waiting_human' | 'completed' | 'failed' | 'cancelled';
}

export function LiveProgress({ lines, records, status = 'running' }: LiveProgressProps) {
  if (lines.length === 0) {
    return (
      <div className={styles.consoleShell}>
        <ConsoleStatus status={status} />
        <div className={styles.consoleEmpty}>
          <EmptyState
            icon={status === 'completed' ? 'Check' : status === 'failed' ? 'Activity' : 'Clock'}
            title={
              status === 'completed'
                ? uiText('console.run.completed.b70deb')
                : status === 'failed'
                  ? uiText('console.run.completed.with.an.error.ea8413')
                  : uiText('console.waiting.for.run.events.0f7362')
            }
            description={
              status === 'completed'
                ? uiText('console.the.task.finished.without.additional.console.output.52c4fb')
                : status === 'failed'
                  ? uiText('components.the.task.ended.before.producing.additional.console.output.7a0589')
                  : uiText('console.inputs.tool.calls.validations.and.errors.will.appear.here.cf1229')
            }
            density="inline"
            role="status"
          />
        </div>
      </div>
    );
  }

  const { mainLane, parallelLanes } = buildLiveProgressLanes(lines, records);

  return (
    <div className={styles.consoleShell}>
      <ConsoleStatus status={status} />
      <div className={styles.contentColumn}>
        <LiveProgressPane lane={mainLane} fill />
        {parallelLanes.length > 0 && (
          <div className={styles.parallelGrid}>
            {parallelLanes.map((lane) => (
              <LiveProgressPane key={lane.key} lane={lane} compact />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ConsoleStatus({ status }: { status: NonNullable<LiveProgressProps['status']> }) {
  const terminal = status === 'completed' || status === 'failed' || status === 'cancelled';
  const label =
    status === 'completed'
      ? uiText('console.run.completed.b70deb')
      : status === 'failed'
        ? uiText('console.completed.with.an.error.7357d2')
        : status === 'cancelled'
          ? uiText('console.run.canceled.04fdcc')
          : status === 'waiting_human'
            ? uiText('lines.status.waitingHuman')
            : status === 'pending'
              ? uiText('console.waiting.to.run.5348f4')
              : uiText('components.running.live.82a0e5');
  return (
    <div className={styles.consoleStatus}>
      <span className={styles.consoleDot} style={{ background: status === 'failed' ? 'var(--lk-err)' : terminal ? 'var(--lk-ok)' : 'var(--lk-run)' }} />
      {label}
    </div>
  );
}

function LiveProgressPane({ lane, compact = false, fill = false }: { lane: LiveProgressLane; compact?: boolean; fill?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const progressSignature = lane.lines.map((line) => `${line.id}:${line.text?.length ?? 0}`).join('|');

  useEffect(() => {
    if (!progressSignature) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [progressSignature]);

  return (
    <div className={styles.pane} style={{ flex: fill ? 1 : undefined, minHeight: fill ? 0 : undefined }}>
      <Text as="div" tone="default" className={styles.paneHeader} style={{ padding: compact ? '7px 9px' : '8px 10px' }}>
        <span className={styles.laneDot} style={{ background: lane.lines.some((line) => line.kind === 'error') ? 'var(--lk-err)' : 'var(--lk-run)' }} />
        <span className={styles.laneTitle} style={{ fontSize: compact ? 11 : 12 }} title={lane.title}>
          {lane.title}
        </span>
        {lane.subtitle && (
          <Text as="span" tone="subtle" className={styles.laneSubtitle} title={lane.subtitle}>
            {lane.subtitle}
          </Text>
        )}
      </Text>
      <Text
        ref={scrollRef}
        as="div"
        tone="default"
        className={styles.paneBody}
        style={{
          flex: fill ? 1 : undefined,
          minHeight: compact ? 150 : fill ? 300 : 190,
          maxHeight: compact ? 220 : fill ? 'none' : 280,
          padding: compact ? 9 : 10,
          fontSize: compact ? 11 : 11.5,
        }}
      >
        {lane.lines.length === 0 ? (
          <Text as="span" tone="muted">
            {uiText('components.waiting.for.events.from.this.branch.b0a474')}
          </Text>
        ) : (
          lane.lines.map((line) => <LiveProgressSegment key={line.id} line={line} />)
        )}
      </Text>
    </div>
  );
}

function LiveProgressSegment({ line }: { line: LiveProgressLine }) {
  const label = line.stepName ? `${line.stepName}${line.attempt ? uiText('console.attempt.2863a4', { value0: line.attempt }) : ''}` : undefined;
  if (line.kind === 'reasoning') {
    return (
      <Text as="div" tone="muted" className={styles.reasoningText}>
        <span className={styles.segmentLabel}>Think</span>
        {line.text || '...'}
      </Text>
    );
  }
  if (line.kind === 'text-delta') {
    return (
      <Text as="div" size={12} tone="default" className={styles.deltaText}>
        {line.text ?? ''}
      </Text>
    );
  }
  if (line.kind === 'tool-call') {
    return (
      <Text as="div" tone="info" className={styles.wrapAnywhere}>
        <span className={styles.segmentLabel}>Tool call</span>
        {line.toolName ?? 'tool'}
        {line.payload !== undefined && (
          <Text as="span" tone="muted">
            {' '}
            {stringifyProgressPayload(line.payload)}
          </Text>
        )}
      </Text>
    );
  }
  if (line.kind === 'tool-result') {
    return (
      <Text as="div" tone="secondary" className={styles.wrapAnywhere}>
        <span className={styles.segmentLabel}>Tool output</span>
        {stringifyProgressPayload(line.payload ?? line.text ?? '')}
      </Text>
    );
  }
  if (line.kind === 'tool-error') {
    return (
      <Text as="div" tone="err" className={styles.wrapAnywhere}>
        <span className={styles.segmentLabel}>Tool error</span>
        {line.toolName ?? 'tool'} {stringifyProgressPayload(line.payload ?? line.text ?? '')}
      </Text>
    );
  }
  if (line.kind === 'step-start') {
    return (
      <Text as="div" tone="muted" className={styles.wrapAnywhere}>
        <span className={styles.segmentLabel}>Step</span>
        {label ? uiText('console.started.31a4dc', { value0: label }) : uiText('components.started.d0519f')}
      </Text>
    );
  }
  if (line.kind === 'step-done') {
    return (
      <Text as="div" tone="ok" className={styles.wrapAnywhere}>
        <span className={styles.segmentLabel}>Step</span>
        {label ? uiText('console.completed.96eab9', { value0: label }) : uiText('console.completed.dbeb4d')}
      </Text>
    );
  }
  if (line.kind === 'quality-gate-result') {
    return (
      <div className={styles.wrapAnywhere} style={{ color: line.passed ? 'var(--lk-ok)' : 'var(--lk-err)' }}>
        <span className={styles.segmentLabel}>{uiText('components.validator.4a4c1a')}</span>
        {label ? `${label} ` : ''}
        {line.passed ? uiText('components.approved.23e9e7') : uiText('components.changes.requested.c87a42')}
      </div>
    );
  }
  return (
    <Text as="div" tone="err" className={styles.wrapAnywhere}>
      <span className={styles.segmentLabel}>{uiText('connectors.error.8dba36')}</span>
      {line.text ?? uiText('console.run.error.d1f9c6')}
    </Text>
  );
}
