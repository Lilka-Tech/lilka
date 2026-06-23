import type { CSSProperties } from 'react';
import { useState } from 'react';
import { InspectorPanel } from '@/client/lilka/features/console/components/InspectorPanel';
import { TeamRosterList } from '@/client/lilka/features/console/components/TeamRosterList';
import { trpc } from '@/client/lilka/service';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { AgencyDagView } from './DagView';

type ViewMode = 'list' | 'graph';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
  width: '100%',
  position: 'relative',
  background: 'var(--lk-bg)',
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '6px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const toggleBtnStyle = (active: boolean): CSSProperties => ({
  padding: '4px 10px',
  fontSize: 12,
  borderRadius: 'var(--lk-r-md, 6px)',
  border: 'none',
  cursor: 'pointer',
  background: active ? 'var(--lk-accent)' : 'transparent',
  color: active ? '#fff' : 'var(--lk-fg)',
  fontWeight: 500,
});

const contentStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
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
 * EditorTab — Team Grid (list) or DAG visual (graph) with InspectorPanel.
 */
export function EditorTab({ agencyId }: EditorTabProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: !!agencyId });
  const steps = (stepsQuery.data ?? []) as StepResponse[];

  const requestAddStep = () => {
    setSelectedNodeId(null);
  };

  return (
    <div style={rootStyle}>
      <div style={toolbarStyle}>
        <button type="button" style={toggleBtnStyle(viewMode === 'list')} onClick={() => setViewMode('list')}>
          Lista
        </button>
        <button type="button" style={toggleBtnStyle(viewMode === 'graph')} onClick={() => setViewMode('graph')}>
          Grafo
        </button>
      </div>
      <div style={contentStyle}>
        {viewMode === 'list' ? (
          <div style={rosterPaneStyle}>
            <TeamRosterList agencyId={agencyId} selectedStepId={selectedNodeId} onSelectStep={setSelectedNodeId} onAddStep={requestAddStep} />
          </div>
        ) : (
          <div style={rosterPaneStyle}>
            <AgencyDagView steps={steps} activeStepId={selectedNodeId} onStepClick={setSelectedNodeId} />
          </div>
        )}
        <div style={inspectorPaneStyle}>
          <InspectorPanel agencyId={agencyId} selectedStepId={selectedNodeId} onStepDeleted={() => setSelectedNodeId(null)} onStepCreated={setSelectedNodeId} />
        </div>
      </div>
    </div>
  );
}
