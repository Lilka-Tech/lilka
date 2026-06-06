// @ts-nocheck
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
const ASIDE_COLLAPSED_WIDTH = 44;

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
};

const collapseToggleRow: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  padding: '8px 8px 6px 12px',
  borderBottom: '1px solid var(--lk-border)',
  minHeight: 44,
};

const collapsedColStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  padding: '8px 0',
  borderBottom: '1px solid var(--lk-border)',
  minHeight: 44,
};

const inspectorHeadingStyle: CSSProperties = {
  minWidth: 0,
  flex: 1,
};

const inspectorTitleStyle: CSSProperties = {
  minWidth: 0,
  fontSize: 12.5,
  fontWeight: 650,
  lineHeight: 1.3,
  color: 'var(--lk-fg)',
  overflowWrap: 'anywhere',
  textWrap: 'pretty',
};

const inspectorHintStyle: CSSProperties = {
  marginTop: 1,
  minWidth: 0,
  fontSize: 10.5,
  lineHeight: 1.35,
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
  textWrap: 'pretty',
};

const inspectorToggleButtonStyle: CSSProperties = {
  flex: '0 0 44px',
  width: 44,
  minWidth: 44,
  minHeight: 44,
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
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

  const requestAddStep = () => {
    setInspectorCollapsed(false);
    setSelectedNodeId(null);
  };

  const asideStyle: CSSProperties = {
    ...asideBaseStyle,
    width: inspectorCollapsed ? ASIDE_COLLAPSED_WIDTH : ASIDE_OPEN_WIDTH,
    maxWidth: inspectorCollapsed ? ASIDE_COLLAPSED_WIDTH : 'calc(100vw - 12px)',
  };

  const inspector = (
    <aside
      id="agency-flow-inspector"
      style={asideStyle}
      aria-label={inspectorCollapsed ? 'Inspector do flow recolhido' : undefined}
      aria-labelledby={inspectorCollapsed ? undefined : 'agency-flow-inspector-title'}
    >
      {inspectorCollapsed ? (
        <div style={collapsedColStyle}>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} />}
            aria-label="Mostrar inspector do flow"
            aria-expanded={false}
            aria-controls="agency-flow-inspector-panel"
            onClick={() => setInspectorCollapsed(false)}
            data-tip="Mostrar inspector"
            style={inspectorToggleButtonStyle}
          />
        </div>
      ) : (
        <>
          <div style={collapseToggleRow}>
            <div style={inspectorHeadingStyle}>
              <div id="agency-flow-inspector-title" style={inspectorTitleStyle}>
                Inspector do flow
              </div>
              <div style={inspectorHintStyle}>{selectedNodeId ? 'Editando passo selecionado' : 'Selecione um passo ou crie o próximo'}</div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              leftIcon={<Icon name="ChevR" size="sm" />}
              aria-label="Ocultar inspector do flow"
              aria-expanded={true}
              aria-controls="agency-flow-inspector-panel"
              onClick={() => setInspectorCollapsed(true)}
              data-tip="Ocultar inspector"
              style={inspectorToggleButtonStyle}
            />
          </div>
          <div id="agency-flow-inspector-panel" style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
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
  );

  return (
    <div style={rootStyle}>
      <FlowCanvas agencyId={agencyId} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} onAddStep={requestAddStep} />
      {inspector && typeof document !== 'undefined' ? createPortal(inspector, document.body) : inspector}
    </div>
  );
}
