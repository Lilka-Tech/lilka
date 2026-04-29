import type { CSSProperties } from 'react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FlowCanvas } from '@/client/lilka/features/console/components/FlowCanvas';
import { InspectorPanel } from '@/client/lilka/features/console/components/InspectorPanel';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
  width: '100%',
  position: 'relative',
};

const ASIDE_OPEN_WIDTH = 308;
const ASIDE_COLLAPSED_WIDTH = 40;

const asideBaseStyle: CSSProperties = {
  position: 'fixed',
  top: 44,
  right: 0,
  bottom: 0,
  height: 'calc(100vh - 44px)',
  maxWidth: 'calc(100vw - 12px)',
  zIndex: 30,
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  boxShadow: 'var(--lk-sh-3)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  transition: 'width 160ms ease',
};

const collapseToggleRow: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  padding: '6px 6px 0 6px',
};

const collapsedColStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  paddingTop: 6,
};

export interface EditorTabProps {
  agencyId: string;
  zenMode?: boolean;
}

/**
 * EditorTab — wires the prebuilt `FlowCanvas` organism with the
 * `InspectorPanel` to the right. The selected-node id is local state
 * here because it's tab-scoped (no need to persist across tab switches).
 */
export function EditorTab({ agencyId, zenMode = false }: EditorTabProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

  const asideStyle: CSSProperties = {
    ...asideBaseStyle,
    width: inspectorCollapsed ? ASIDE_COLLAPSED_WIDTH : ASIDE_OPEN_WIDTH,
  };

  const inspector =
    !zenMode && selectedNodeId ? (
      <aside style={asideStyle} aria-label="Inspector do flow">
        {inspectorCollapsed ? (
          <div style={collapsedColStyle}>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              leftIcon={<Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />}
              aria-label="Expandir inspector"
              aria-expanded={false}
              onClick={() => setInspectorCollapsed(false)}
              data-tip="Expandir inspector"
            />
          </div>
        ) : (
          <>
            <div style={collapseToggleRow}>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                leftIcon={<Icon name="ChevR" size="sm" />}
                aria-label="Colapsar inspector"
                aria-expanded={true}
                onClick={() => setInspectorCollapsed(true)}
                data-tip="Colapsar inspector"
              />
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <InspectorPanel
                agencyId={agencyId}
                selectedStepId={selectedNodeId}
                onStepDeleted={() => setSelectedNodeId(null)}
                onStepCreated={setSelectedNodeId}
              />
            </div>
          </>
        )}
      </aside>
    ) : null;

  return (
    <div style={rootStyle}>
      <FlowCanvas agencyId={agencyId} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} zenMode={zenMode} />
      {inspector && typeof document !== 'undefined' ? createPortal(inspector, document.body) : inspector}
    </div>
  );
}
