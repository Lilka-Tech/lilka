import type { CSSProperties } from 'react';

interface PlaygroundMetricsProps {
  latencyMs?: number;
  tokens?: {
    prompt: number;
    completion: number;
    total: number;
  };
  costEstimation?: number | null;
}

const containerStyle: CSSProperties = {
  display: 'flex',
  gap: '16px',
  padding: '8px 12px',
  backgroundColor: 'var(--lk-bg-2)',
  borderTop: '1px solid var(--lk-border)',
  fontSize: '12px',
  color: 'var(--lk-fg-3)',
};

const metricItemStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
};

const valueStyle: CSSProperties = {
  color: 'var(--lk-fg)',
  fontWeight: 600,
  fontSize: '13px',
};

export function PlaygroundMetrics({ latencyMs, tokens, costEstimation }: PlaygroundMetricsProps) {
  if (latencyMs === undefined) return null;

  return (
    <div style={containerStyle}>
      <div style={metricItemStyle}>
        <span>Latency</span>
        <span style={valueStyle}>{(latencyMs / 1000).toFixed(2)}s</span>
      </div>
      {tokens && (
        <>
          <div style={metricItemStyle}>
            <span>Tokens (In/Out)</span>
            <span style={valueStyle}>
              {tokens.prompt} / {tokens.completion}
            </span>
          </div>
          <div style={metricItemStyle}>
            <span>Total Tokens</span>
            <span style={valueStyle}>{tokens.total}</span>
          </div>
        </>
      )}
      {costEstimation !== undefined && costEstimation !== null && (
        <div style={metricItemStyle}>
          <span>Est. Cost</span>
          <span style={valueStyle}>${costEstimation.toFixed(5)}</span>
        </div>
      )}
    </div>
  );
}
