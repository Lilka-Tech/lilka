import type { CSSProperties } from 'react';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 };
const headerCardStyle: CSSProperties = {
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};
const headerTitleStyle: CSSProperties = { fontSize: 14, fontWeight: 700, color: 'var(--lk-fg)', display: 'flex', alignItems: 'center', gap: 8 };
const objectiveStyle: CSSProperties = { fontSize: 12, color: 'var(--lk-fg-2)', lineHeight: 1.5, overflowWrap: 'anywhere' };
const progressRowStyle: CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11, color: 'var(--lk-fg-3)' };
const chipStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 999,
  padding: '2px 8px',
  background: 'var(--lk-bg-2)',
  fontSize: 11,
  fontWeight: 600,
};
const iterationCardStyle: CSSProperties = {
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};
const iterationHeaderStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 650, color: 'var(--lk-fg)' };
const outputStyle: CSSProperties = { fontSize: 12, lineHeight: 1.55, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const footerStyle: CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 };
const summaryCardStyle: CSSProperties = {
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-accent-soft)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};
const pulseStyle: CSSProperties = {
  display: 'inline-block',
  width: 8,
  height: 8,
  borderRadius: '50%',
  background: 'var(--lk-accent)',
  animation: 'pulse 1.5s infinite',
};

type IterationRecord = {
  taskId: string;
  iteration: number;
  status: string;
  output?: string | null;
  decision?: string | null;
  createdAt: string;
  completedAt?: string | null;
};

export interface GoalIterationsListProps {
  goal: {
    id: string;
    title: string;
    objective: string;
    status: string;
    iterationCount: number;
    maxIterations: number;
    summary: string | null;
    lastDecisionReason: string | null;
    iterations: IterationRecord[] | null;
  };
}

const STATUS_COLORS: Record<string, CSSProperties> = {
  completed: { background: 'oklch(0.92 0.06 145)', color: 'oklch(0.35 0.1 145)' },
  created: { background: 'oklch(0.92 0.06 240)', color: 'oklch(0.35 0.1 240)' },
  failed: { background: 'oklch(0.92 0.06 25)', color: 'oklch(0.4 0.12 25)' },
  cancelled: { background: 'var(--lk-bg-2)', color: 'var(--lk-fg-3)' },
};

const DECISION_COLORS: Record<string, CSSProperties> = {
  continue: { background: 'oklch(0.92 0.06 240)', color: 'oklch(0.35 0.1 240)' },
  complete: { background: 'oklch(0.92 0.06 145)', color: 'oklch(0.35 0.1 145)' },
  blocked: { background: 'oklch(0.92 0.08 85)', color: 'oklch(0.4 0.12 85)' },
  failed: { background: 'oklch(0.92 0.06 25)', color: 'oklch(0.4 0.12 25)' },
};

const STATUS_LABELS: Record<string, string> = {
  active: 'ativa',
  paused: 'pausada',
  completed: 'concluída',
  failed: 'falhou',
  blocked: 'bloqueada',
  cancelled: 'cancelada',
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function GoalIterationsList({ goal }: GoalIterationsListProps) {
  const iterations = goal.iterations ?? [];
  const isTerminal = ['completed', 'failed', 'blocked', 'cancelled'].includes(goal.status);
  const isRunning = goal.status === 'active' && iterations.length > 0 && iterations[iterations.length - 1]?.status === 'created';

  return (
    <div style={rootStyle}>
      <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>

      <div style={headerCardStyle}>
        <div style={headerTitleStyle}>
          <span>🎯</span>
          <span>{goal.title}</span>
        </div>
        <div style={objectiveStyle}>{goal.objective}</div>
        <div style={progressRowStyle}>
          <span style={{ ...chipStyle, ...(STATUS_COLORS[goal.status] ?? {}) }}>{STATUS_LABELS[goal.status] ?? goal.status}</span>
          <span style={chipStyle}>
            {goal.iterationCount}/{goal.maxIterations} loops
          </span>
        </div>
      </div>

      {iterations.map((iter) => (
        <div key={iter.taskId} style={iterationCardStyle}>
          <div style={iterationHeaderStyle}>
            <span>Iteração {iter.iteration}</span>
            <span style={{ ...chipStyle, ...(STATUS_COLORS[iter.status] ?? {}) }}>{iter.status}</span>
            {iter.status === 'created' && <span role="img" style={pulseStyle} aria-label="Executando" />}
          </div>
          {iter.output && <div style={outputStyle}>{iter.output}</div>}
          <div style={footerStyle}>
            {iter.decision && <span style={{ ...chipStyle, ...(DECISION_COLORS[iter.decision] ?? {}) }}>{iter.decision}</span>}
            {iter.createdAt && <span>{formatTime(iter.createdAt)}</span>}
            {iter.completedAt && <span>→ {formatTime(iter.completedAt)}</span>}
          </div>
        </div>
      ))}

      {isRunning && (
        <div style={{ ...iterationCardStyle, borderStyle: 'dashed', opacity: 0.7 }}>
          <div style={iterationHeaderStyle}>
            <span style={pulseStyle} />
            <span>Executando iteração {goal.iterationCount}…</span>
          </div>
        </div>
      )}

      {isTerminal && goal.summary && (
        <div style={summaryCardStyle}>
          <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--lk-fg)' }}>Resumo final</div>
          <div style={outputStyle}>{goal.summary}</div>
          {goal.lastDecisionReason && <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>{goal.lastDecisionReason}</div>}
        </div>
      )}
    </div>
  );
}
