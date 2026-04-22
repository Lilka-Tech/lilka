import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import {
  FLOW_CANVAS_TOOLBAR_EVENT,
  FlowCanvas,
  type FlowCanvasToolbarAction,
  type FlowCanvasToolbarEventDetail,
} from '@/client/lilka/features/console/components/FlowCanvas';
import { InspectorPanel } from '@/client/lilka/features/console/components/InspectorPanel';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
};

const ASIDE_OPEN_WIDTH = 308;
const ASIDE_COLLAPSED_WIDTH = 40;

const asideBaseStyle: CSSProperties = {
  flexShrink: 0,
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  transition: 'width 160ms ease',
  position: 'relative',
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
}

const STEP_NAME_BY_ACTION: Record<FlowCanvasToolbarAction, string> = {
  agent: 'Novo agente',
  parallel: 'Paralelo',
  condition: 'Condição',
  subagency: 'Subagência',
  add: 'Novo passo',
};

const STEP_DESCRIPTION_BY_ACTION: Record<FlowCanvasToolbarAction, string> = {
  agent: 'Atribua um agente pelo inspector.',
  parallel: 'Divide o fluxo em branches paralelos.',
  condition: 'Ramifica com base em uma condição.',
  subagency: 'Aninha outra agência como passo.',
  add: 'Passo genérico.',
};

/**
 * EditorTab — wires the prebuilt `FlowCanvas` organism with the
 * `InspectorPanel` to the right. The selected-node id is local state
 * here because it's tab-scoped (no need to persist across tab switches).
 *
 * Also listens to `FLOW_CANVAS_TOOLBAR_EVENT` so the palette "click-to-add"
 * creates a step via `stepRouter.createStep` and lands the new node in the
 * editor. Position is auto-layouted by `useFlowLayout`; we pass an order
 * derived from the current step count so the node shows after existing ones.
 */
export function EditorTab({ agencyId }: EditorTabProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const utils = trpc.useUtils();
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: !!agencyId });
  const createStep = trpc.stepRouter.createStep.useMutation({
    onSuccess: (step) => {
      utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
      utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
      utils.agencyRouter.queryAgencies.invalidate();
      if (step?.id) setSelectedNodeId(step.id);
    },
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (event: Event) => {
      const customEvent = event as CustomEvent<FlowCanvasToolbarEventDetail>;
      const detail = customEvent.detail;
      if (!detail || detail.agencyId !== agencyId) return;
      const nextOrder = (stepsQuery.data?.length ?? 0) + 1;
      createStep.mutate({
        agencyId,
        name: STEP_NAME_BY_ACTION[detail.action],
        description: STEP_DESCRIPTION_BY_ACTION[detail.action],
        order: nextOrder,
      });
    };
    window.addEventListener(FLOW_CANVAS_TOOLBAR_EVENT, handler);
    return () => window.removeEventListener(FLOW_CANVAS_TOOLBAR_EVENT, handler);
  }, [agencyId, createStep, stepsQuery.data]);

  const asideStyle: CSSProperties = {
    ...asideBaseStyle,
    width: inspectorCollapsed ? ASIDE_COLLAPSED_WIDTH : ASIDE_OPEN_WIDTH,
  };

  return (
    <div style={rootStyle}>
      <FlowCanvas agencyId={agencyId} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} />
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
              <InspectorPanel agencyId={agencyId} selectedStepId={selectedNodeId} />
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
