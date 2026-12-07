import { type CSSProperties, useEffect, useRef } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import {
  buildLiveProgressLanes,
  type LiveProgressLane,
  type LiveProgressLine,
  type LiveProgressRecord,
  stringifyProgressPayload,
} from './LiveProgress.helpers';

interface LiveProgressProps {
  lines: LiveProgressLine[];
  records: LiveProgressRecord[];
  status?: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
}

export function LiveProgress({ lines, records, status = 'running' }: LiveProgressProps) {
  if (lines.length === 0) {
    return (
      <div style={consoleShellStyle}>
        <ConsoleStatus status={status} />
        <div style={consoleEmptyStyle}>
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
    <div style={consoleShellStyle}>
      <ConsoleStatus status={status} />
      <div style={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column', gap: 10, padding: 10 }}>
        <LiveProgressPane lane={mainLane} fill />
        {parallelLanes.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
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
          : status === 'pending'
            ? uiText('console.waiting.to.run.5348f4')
            : uiText('components.running.live.82a0e5');
  return (
    <div style={consoleStatusStyle}>
      <span style={{ ...consoleDotStyle, background: status === 'failed' ? 'var(--lk-err)' : terminal ? 'var(--lk-ok)' : 'var(--lk-run)' }} />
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
    <div
      style={{
        display: 'flex',
        flex: fill ? 1 : undefined,
        minHeight: fill ? 0 : undefined,
        flexDirection: 'column',
        border: '1px solid color-mix(in oklab, var(--lk-fg) 15%, transparent)',
        background: 'var(--lk-bg-solid)',
        borderRadius: 8,
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minWidth: 0,
          padding: compact ? '7px 9px' : '8px 10px',
          borderBottom: '1px solid var(--lk-border)',
          background: 'var(--lk-bg-2-solid)',
          color: 'var(--lk-fg)',
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: 999,
            background: lane.lines.some((line) => line.kind === 'error') ? 'var(--lk-err)' : 'var(--lk-run)',
          }}
        />
        <span
          style={{ minWidth: 0, fontSize: compact ? 11 : 12, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          title={lane.title}
        >
          {lane.title}
        </span>
        {lane.subtitle && (
          <span style={{ flexShrink: 0, color: 'var(--lk-fg-4)', fontSize: 10.5 }} title={lane.subtitle}>
            {lane.subtitle}
          </span>
        )}
      </div>
      <div
        ref={scrollRef}
        style={{
          flex: fill ? 1 : undefined,
          minHeight: compact ? 150 : fill ? 300 : 190,
          maxHeight: compact ? 220 : fill ? 'none' : 280,
          overflowY: 'auto',
          padding: compact ? 9 : 10,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          fontFamily: 'var(--lk-ff-mono)',
          fontSize: compact ? 11 : 11.5,
          lineHeight: 1.65,
          color: 'var(--lk-fg)',
        }}
      >
        {lane.lines.length === 0 ? (
          <span style={{ color: 'var(--lk-fg-3)' }}>{uiText('components.waiting.for.events.from.this.branch.b0a474')}</span>
        ) : (
          lane.lines.map((line) => <LiveProgressSegment key={line.id} line={line} />)
        )}
      </div>
    </div>
  );
}

function LiveProgressSegment({ line }: { line: LiveProgressLine }) {
  const label = line.stepName ? `${line.stepName}${line.attempt ? uiText('console.attempt.2863a4', { value0: line.attempt }) : ''}` : undefined;
  if (line.kind === 'reasoning') {
    return (
      <div style={{ color: 'var(--lk-fg-3)', fontStyle: 'italic', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>Think</span>
        {line.text || '...'}
      </div>
    );
  }
  if (line.kind === 'text-delta') {
    return <div style={{ fontFamily: 'var(--lk-ff)', fontSize: 12, color: 'var(--lk-fg)', marginBottom: 4, overflowWrap: 'anywhere' }}>{line.text ?? ''}</div>;
  }
  if (line.kind === 'tool-call') {
    return (
      <div style={{ color: 'var(--lk-info)', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>Tool call</span>
        {line.toolName ?? 'tool'}
        {line.payload !== undefined && <span style={{ color: 'var(--lk-fg-3)' }}> {stringifyProgressPayload(line.payload)}</span>}
      </div>
    );
  }
  if (line.kind === 'tool-result') {
    return (
      <div style={{ color: 'var(--lk-fg-2)', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>Tool output</span>
        {stringifyProgressPayload(line.payload ?? line.text ?? '')}
      </div>
    );
  }
  if (line.kind === 'tool-error') {
    return (
      <div style={{ color: 'var(--lk-err)', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>Tool error</span>
        {line.toolName ?? 'tool'} {stringifyProgressPayload(line.payload ?? line.text ?? '')}
      </div>
    );
  }
  if (line.kind === 'step-start') {
    return (
      <div style={{ color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>Step</span>
        {label ? uiText('console.started.31a4dc', { value0: label }) : uiText('components.started.d0519f')}
      </div>
    );
  }
  if (line.kind === 'step-done') {
    return (
      <div style={{ color: 'var(--lk-ok)', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>Step</span>
        {label ? uiText('console.completed.96eab9', { value0: label }) : uiText('console.completed.dbeb4d')}
      </div>
    );
  }
  if (line.kind === 'quality-gate-result') {
    return (
      <div style={{ color: line.passed ? 'var(--lk-ok)' : 'var(--lk-err)', overflowWrap: 'anywhere' }}>
        <span style={progressSegmentLabelStyle}>{uiText('components.validator.4a4c1a')}</span>
        {label ? `${label} ` : ''}
        {line.passed ? uiText('components.approved.23e9e7') : uiText('components.changes.requested.c87a42')}
      </div>
    );
  }
  return (
    <div style={{ color: 'var(--lk-err)', overflowWrap: 'anywhere' }}>
      <span style={progressSegmentLabelStyle}>{uiText('connectors.error.8dba36')}</span>
      {line.text ?? uiText('console.run.error.d1f9c6')}
    </div>
  );
}

const progressSegmentLabelStyle: CSSProperties = {
  display: 'inline-block',
  minWidth: 72,
  marginRight: 8,
  color: 'var(--lk-fg-4)',
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 700,
};

const consoleShellStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  minHeight: 420,
  width: '100%',
  flexDirection: 'column',
  overflow: 'hidden',
  borderRadius: 9,
  background: 'var(--lk-bg-solid)',
  color: 'var(--lk-fg)',
};
const consoleStatusStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 36,
  padding: '0 12px',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-fg) 14%, transparent)',
  background: 'var(--lk-bg-2-solid)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11.5,
  fontWeight: 600,
};
const consoleDotStyle: CSSProperties = { width: 8, height: 8, borderRadius: 999, flexShrink: 0 };
const consoleEmptyStyle: CSSProperties = { display: 'grid', flex: 1, minHeight: 0, placeItems: 'center', padding: 24 };
