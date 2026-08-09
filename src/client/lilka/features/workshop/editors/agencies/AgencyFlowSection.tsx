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
}

/**
 * Agency Flow section. Wraps the existing EditorTab (DAG workflow editor).
 */
export function AgencyFlowSection({ agencyId }: AgencyFlowSectionProps) {
  return (
    <div style={rootStyle}>
      <EditorTab agencyId={agencyId} />
    </div>
  );
}
