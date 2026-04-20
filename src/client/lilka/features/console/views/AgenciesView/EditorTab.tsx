import type { CSSProperties } from 'react';
import { useState } from 'react';
import { FlowCanvas } from '@/client/lilka/components/organisms/FlowCanvas';
import { InspectorPanel } from '@/client/lilka/components/organisms/InspectorPanel';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
};

const asideStyle: CSSProperties = {
  width: 308,
  flexShrink: 0,
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

export interface EditorTabProps {
  agencyId: string;
}

/**
 * EditorTab — wires the prebuilt `FlowCanvas` organism with the
 * `InspectorPanel` to the right. The selected-node id is local state
 * here because it's tab-scoped (no need to persist across tab switches).
 */
export function EditorTab({ agencyId }: EditorTabProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  return (
    <div style={rootStyle}>
      <FlowCanvas agencyId={agencyId} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} />
      <aside style={asideStyle} aria-label="Inspector do flow">
        <InspectorPanel agencyId={agencyId} selectedStepId={selectedNodeId} />
      </aside>
    </div>
  );
}
