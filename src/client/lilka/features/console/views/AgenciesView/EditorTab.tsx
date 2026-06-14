// @ts-nocheck
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { InspectorPanel } from '@/client/lilka/features/console/components/InspectorPanel';
import { TeamRosterList } from '@/client/lilka/features/console/components/TeamRosterList';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
  width: '100%',
  position: 'relative',
  background: 'var(--lk-bg)',
};

const rosterPaneStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  borderRight: '1px solid var(--lk-border)',
};

const inspectorPaneStyle: CSSProperties = {
  width: 340,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

export interface EditorTabProps {
  agencyId: string;
}

/**
 * EditorTab — Approach A: Team Grid.
 * Replaces the FlowCanvas with a clean TeamRosterList (left)
 * and an InspectorPanel (right).
 */
export function EditorTab({ agencyId }: EditorTabProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const requestAddStep = () => {
    setSelectedNodeId(null);
  };

  return (
    <div style={rootStyle}>
      <div style={rosterPaneStyle}>
        <TeamRosterList agencyId={agencyId} selectedStepId={selectedNodeId} onSelectStep={setSelectedNodeId} onAddStep={requestAddStep} />
      </div>
      <div style={inspectorPaneStyle}>
        <InspectorPanel agencyId={agencyId} selectedStepId={selectedNodeId} onStepDeleted={() => setSelectedNodeId(null)} onStepCreated={setSelectedNodeId} />
      </div>
    </div>
  );
}
