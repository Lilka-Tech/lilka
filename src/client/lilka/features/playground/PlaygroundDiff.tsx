import type { CSSProperties } from 'react';

interface PlaygroundDiffProps {
  originalText?: string;
  newText?: string;
}

const diffContainerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '16px',
  whiteSpace: 'pre-wrap',
  fontFamily: 'monospace',
  fontSize: '13px',
  color: 'var(--lk-fg)',
  backgroundColor: 'var(--lk-bg)',
};

export function PlaygroundDiff({ originalText, newText }: PlaygroundDiffProps) {
  // A naive approach for now, showing the new text. 
  // True diffing would use a library like 'diff' or 'diff-match-patch'.
  
  if (!newText) {
    return <div style={diffContainerStyle}>No output generated yet.</div>;
  }

  return (
    <div style={diffContainerStyle}>
      {newText}
    </div>
  );
}
