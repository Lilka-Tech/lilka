import type { CSSProperties } from 'react';
import { PlaygroundDiff } from './PlaygroundDiff';
import { PlaygroundMetrics } from './PlaygroundMetrics';

interface PlaygroundPanelProps {
  modelName: string;
  result?: {
    success: boolean;
    text?: string;
    error?: string;
    latencyMs?: number;
    tokens?: { prompt: number; completion: number; total: number };
    costEstimation?: number | null;
  };
}

const panelStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  borderRight: '1px solid var(--lk-border)',
  minWidth: 0,
};

const headerStyle: CSSProperties = {
  padding: '12px 16px',
  backgroundColor: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  fontWeight: 600,
  fontSize: '14px',
  color: 'var(--lk-fg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const errorStyle: CSSProperties = {
  flex: 1,
  padding: '16px',
  color: 'var(--lk-danger)',
  backgroundColor: 'var(--lk-bg)',
  fontFamily: 'monospace',
  whiteSpace: 'pre-wrap',
  fontSize: '13px',
};

export function PlaygroundPanel({ modelName, result }: PlaygroundPanelProps) {
  return (
    <div style={panelStyle}>
      <div style={headerStyle}>
        <span>{modelName}</span>
      </div>
      
      {result?.error ? (
        <div style={errorStyle}>
          {result.error}
        </div>
      ) : (
        <PlaygroundDiff newText={result?.text} />
      )}

      {result?.success && (
        <PlaygroundMetrics 
          latencyMs={result.latencyMs} 
          tokens={result.tokens} 
          costEstimation={result.costEstimation} 
        />
      )}
    </div>
  );
}
