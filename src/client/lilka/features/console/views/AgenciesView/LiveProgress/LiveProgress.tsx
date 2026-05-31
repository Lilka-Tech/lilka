// @ts-nocheck
import { type CSSProperties, useEffect, useRef } from 'react';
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
}

export function LiveProgress({ lines, records }: LiveProgressProps) {
  if (lines.length === 0) {
    return <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Aguardando eventos da execução.</div>;
  }

  const { mainLane, parallelLanes } = buildLiveProgressLanes(lines, records);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <LiveProgressPane lane={mainLane} />
      {parallelLanes.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {parallelLanes.map((lane) => (
            <LiveProgressPane key={lane.key} lane={lane} compact />
          ))}
        </div>
      )}
    </div>
  );
}

function LiveProgressPane({ lane, compact = false }: { lane: LiveProgressLane; compact?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const progressSignature = lane.lines.map((line) => `${line.id}:${line.text?.length ?? 0}`).join('|');

  useEffect(() => {
    if (!progressSignature) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [progressSignature]);

  return (
    <div style={{ border: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)', borderRadius: 8, overflow: 'hidden' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          minWidth: 0,
          padding: compact ? '7px 9px' : '8px 10px',
          borderBottom: '1px solid var(--lk-border)',
          background: 'var(--lk-panel)',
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
        <span style={{ fontSize: compact ? 11 : 12, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lane.title}</span>
        {lane.subtitle && <span style={{ color: 'var(--lk-fg-4)', fontSize: 10.5 }}>{lane.subtitle}</span>}
      </div>
      <div
        ref={scrollRef}
        style={{
          minHeight: compact ? 150 : 190,
          maxHeight: compact ? 220 : 280,
          overflowY: 'auto',
          padding: compact ? 9 : 10,
          whiteSpace: 'pre-wrap',
          fontFamily: 'var(--lk-ff-mono)',
          fontSize: compact ? 11 : 11.5,
          lineHeight: 1.65,
          color: 'var(--lk-fg)',
        }}
      >
        {lane.lines.length === 0 ? (
          <span style={{ color: 'var(--lk-fg-3)' }}>Aguardando eventos.</span>
        ) : (
          lane.lines.map((line) => <LiveProgressSegment key={line.id} line={line} />)
        )}
      </div>
    </div>
  );
}

function LiveProgressSegment({ line }: { line: LiveProgressLine }) {
  const label = line.stepName ? `${line.stepName}${line.attempt ? ` · tentativa ${line.attempt}` : ''}` : undefined;
  if (line.kind === 'reasoning') {
    return (
      <div style={{ color: 'var(--lk-fg-3)', fontStyle: 'italic' }}>
        <span style={progressSegmentLabelStyle}>Think</span>
        {line.text || '...'}
      </div>
    );
  }
  if (line.kind === 'text-delta') {
    return <div style={{ fontFamily: 'var(--lk-ff)', fontSize: 12, color: 'var(--lk-fg)', marginBottom: 4 }}>{line.text ?? ''}</div>;
  }
  if (line.kind === 'tool-call') {
    return (
      <div style={{ color: 'var(--lk-info)' }}>
        <span style={progressSegmentLabelStyle}>Tool call</span>
        {line.toolName ?? 'tool'}
        {line.payload !== undefined && <span style={{ color: 'var(--lk-fg-3)' }}> {stringifyProgressPayload(line.payload)}</span>}
      </div>
    );
  }
  if (line.kind === 'tool-result') {
    return (
      <div style={{ color: 'var(--lk-fg-2)' }}>
        <span style={progressSegmentLabelStyle}>Tool output</span>
        {stringifyProgressPayload(line.payload ?? line.text ?? '')}
      </div>
    );
  }
  if (line.kind === 'step-start') {
    return (
      <div style={{ color: 'var(--lk-fg-3)' }}>
        <span style={progressSegmentLabelStyle}>Step</span>
        {label ? `${label} iniciado` : 'Iniciado'}
      </div>
    );
  }
  if (line.kind === 'step-done') {
    return (
      <div style={{ color: 'var(--lk-ok)' }}>
        <span style={progressSegmentLabelStyle}>Step</span>
        {label ? `${label} concluído` : 'Concluído'}
      </div>
    );
  }
  if (line.kind === 'quality-gate-result') {
    return (
      <div style={{ color: line.passed ? 'var(--lk-ok)' : 'var(--lk-err)' }}>
        <span style={progressSegmentLabelStyle}>Validador</span>
        {label ? `${label} ` : ''}
        {line.passed ? 'aprovado' : 'ajustes solicitados'}
      </div>
    );
  }
  return (
    <div style={{ color: 'var(--lk-err)' }}>
      <span style={progressSegmentLabelStyle}>Erro</span>
      {line.text ?? 'Erro na execução'}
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
