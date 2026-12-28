import type { CSSProperties } from 'react';
import { EditorTab } from '@/client/lilka/features/console/views/AgenciesView/EditorTab';

const rootStyle: CSSProperties = {
  flex: 1,
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

interface AgencyFlowSectionProps {
  agencyId: string;
  selectedStepId?: string | null;
  onSelectStepId?: (stepId: string | null) => void;
}

/**
 * Agency Flow section. Wraps the structured production-line EditorTab.
 */
export function AgencyFlowSection({ agencyId, selectedStepId, onSelectStepId }: AgencyFlowSectionProps) {
  return (
    <div style={rootStyle}>
      <EditorTab agencyId={agencyId} selectedStepId={selectedStepId} onSelectStepId={onSelectStepId} hideHeaderToolbar />
    </div>
  );
}
