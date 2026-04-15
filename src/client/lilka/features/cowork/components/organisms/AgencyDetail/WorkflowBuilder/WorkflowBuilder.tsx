import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext } from '@dnd-kit/sortable';
import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Button } from '@/client/lilka/components/ui/button';
import { cn } from '@/client/lilka/lib/utils';
import { StepEditPanel } from './StepEditPanel';
import { StepNode } from './StepNode';
import { type StepData, useWorkflowSteps } from './useWorkflowSteps';
import { WorkflowCanvas } from './WorkflowCanvas';

const builder = 'flex flex-col gap-[var(--spacing-4)]';
const builderExpanded =
  'fixed inset-0 z-[100] bg-[var(--surface-basis)] p-[var(--spacing-4)] overflow-hidden';
const builderHeader = 'flex justify-between items-center';
const zoomControls = 'flex items-center gap-[var(--spacing-1)]';
const zoomLabel = cn(
  'bg-transparent border-0 text-[var(--on-surface-variant)] text-xs cursor-pointer',
  'px-[var(--spacing-2)] py-[var(--spacing-1)] rounded-sm min-w-[44px] text-center',
  'hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
);
const expandBtn = cn(
  'bg-transparent border border-[var(--outline-variant)] text-[var(--on-surface-variant)]',
  'cursor-pointer p-[var(--spacing-1)] rounded-sm flex items-center justify-center',
  'transition-colors duration-150 ml-[var(--spacing-2)]',
  'hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
);
const viewport = cn(
  'overflow-auto border border-[var(--outline-variant)] rounded-[var(--radius-lg)]',
  'bg-[var(--surface-container-lowest)] min-h-[500px] cursor-default',
  '[background-image:radial-gradient(circle,var(--outline-variant)_1px,transparent_1px)]',
  '[background-size:20px_20px]',
);
const viewportPanning = 'cursor-grabbing select-none';
const viewportExpanded = 'flex-1 min-h-0';
const scaler = 'origin-top-left inline-block min-w-full';

interface WorkflowBuilderProps {
  agencyId: string;
  agencyName?: string;
  executingStepId?: string | null;
}

const ZOOM_MIN = 0.4;
const ZOOM_MAX = 1.5;
const ZOOM_STEP = 0.1;

export const WorkflowBuilder: React.FC<WorkflowBuilderProps> = ({
  agencyId,
  agencyName,
  executingStepId,
}) => {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StepData | null>(null);
  const [zoom, setZoom] = useState(0.85);
  const [isExpanded, setIsExpanded] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  const workflow = useWorkflowSteps(agencyId);

  const getAgentModalities = useCallback(
    (agentId?: string) => {
      if (!agentId || !workflow.agents) return { input: null, output: null };
      const agent = workflow.agents.find((a: any) => a.id === agentId);
      return {
        input: (agent as any)?.inputModalities ?? null,
        output: (agent as any)?.outputModalities ?? null,
      };
    },
    [workflow.agents],
  );

  const topLevelIds = workflow.columns.map((c) => c.parentStep.id);

  const topLevelSteps = workflow.columns.map((c) => c.parentStep);
  const selectedStep = selectedStepId
    ? (topLevelSteps.find((s) => s.id === selectedStepId) ??
      workflow.columns.flatMap((c) => c.parallelSteps).find((s) => s.id === selectedStepId))
    : null;
  const isEntrypointSelected =
    selectedStep?.order === 0 && topLevelSteps.length > 0 && topLevelSteps[0].id === selectedStepId;
  const isOutputSelected =
    selectedStep &&
    !selectedStep.parentId &&
    topLevelSteps.length > 1 &&
    topLevelSteps[topLevelSteps.length - 1].id === selectedStepId;

  const handleDragStart = (event: DragStartEvent) => {
    const step = workflow.columns.find((c) => c.parentStep.id === event.active.id)?.parentStep;
    setActiveStep(step || null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveStep(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = topLevelIds.indexOf(active.id as string);
    const newIndex = topLevelIds.indexOf(over.id as string);
    if (oldIndex !== -1 && newIndex !== -1) {
      workflow.reorderStep(active.id as string, newIndex);
    }
  };

  const handleDeleteStep = (id: string) => {
    workflow.deleteStep(id);
    if (selectedStepId === id) setSelectedStepId(null);
  };

  const handleUpdateStep = useCallback(
    (id: string, data: Parameters<typeof workflow.updateStep>[1]) => {
      workflow.updateStep(id, data);
    },
    [workflow],
  );

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const isMiddleButton = e.button === 1;
    const isModifiedClick = e.button === 0 && (e.ctrlKey || e.metaKey);
    if (!isMiddleButton && !isModifiedClick) return;

    e.preventDefault();
    const viewport = viewportRef.current;
    if (!viewport) return;

    setIsPanning(true);
    panStart.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isPanning) return;
      const viewport = viewportRef.current;
      if (!viewport) return;

      const dx = e.clientX - panStart.current.x;
      const dy = e.clientY - panStart.current.y;
      viewport.scrollLeft = panStart.current.scrollLeft - dx;
      viewport.scrollTop = panStart.current.scrollTop - dy;
    },
    [isPanning],
  );

  const handleMouseUp = useCallback(() => {
    setIsPanning(false);
  }, []);

  const zoomIn = () => setZoom((z) => Math.min(z + ZOOM_STEP, ZOOM_MAX));
  const zoomOut = () => setZoom((z) => Math.max(z - ZOOM_STEP, ZOOM_MIN));
  const zoomReset = () => setZoom(0.85);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
    setZoom((z) => Math.min(Math.max(z + delta, ZOOM_MIN), ZOOM_MAX));
  }, []);

  if (workflow.isLoading) {
    return (
      <div className={builder}>
        <Typography variant="body" color="surface-variant">
          Carregando workflow...
        </Typography>
      </div>
    );
  }

  return (
    <div className={cn(builder, isExpanded && builderExpanded)}>
      <div className={builderHeader}>
        <Typography variant="title">{agencyName || 'Workflow'}</Typography>
        <div className={zoomControls}>
          <Button variant="ghost" size="sm" onClick={zoomOut} disabled={zoom <= ZOOM_MIN}>
            −
          </Button>
          <button type="button" className={zoomLabel} onClick={zoomReset}>
            {Math.round(zoom * 100)}%
          </button>
          <Button variant="ghost" size="sm" onClick={zoomIn} disabled={zoom >= ZOOM_MAX}>
            +
          </Button>
          <button
            type="button"
            className={expandBtn}
            onClick={() => setIsExpanded(!isExpanded)}
            aria-label={isExpanded ? 'Recolher workflow' : 'Expandir workflow'}
          >
            <Icon name={isExpanded ? 'x' : 'monitor'} size={14} />
          </button>
        </div>
      </div>
      <div
        ref={viewportRef}
        className={cn(viewport, isPanning && viewportPanning, isExpanded && viewportExpanded)}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        <div className={scaler} style={{ transform: `scale(${zoom})` }}>
          <DndContext
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={topLevelIds} strategy={horizontalListSortingStrategy}>
              <WorkflowCanvas
                columns={workflow.columns}
                selectedStepId={selectedStepId}
                executingStepId={executingStepId}
                agents={workflow.agents}
                agencies={workflow.agencies}
                onSelectStep={setSelectedStepId}
                onAddSequential={workflow.addSequentialStep}
                onAddParallel={workflow.addParallelStep}
                onDeleteStep={handleDeleteStep}
                onUpdateStep={handleUpdateStep}
                isPending={workflow.isPending}
                agencyId={agencyId}
                onSetSubAgency={workflow.setSubAgency}
                onClearSubAgency={workflow.clearSubAgency}
              />
            </SortableContext>
            <DragOverlay>
              {activeStep && (
                <StepNode
                  id={activeStep.id}
                  name={activeStep.name}
                  isOverlay
                  agentInputModalities={getAgentModalities(activeStep.agentId).input}
                  agentOutputModalities={getAgentModalities(activeStep.agentId).output}
                />
              )}
            </DragOverlay>
          </DndContext>
        </div>
      </div>
      {selectedStep && !isEntrypointSelected && !isOutputSelected && (
        <StepEditPanel
          step={selectedStep}
          agents={workflow.agents}
          allSteps={topLevelSteps
            .filter((s) => !s.parentId)
            .map((s) => ({ id: s.id, name: s.name, order: s.order }))}
          onUpdate={(data) => handleUpdateStep(selectedStep.id, data)}
          onClose={() => setSelectedStepId(null)}
          isPending={workflow.isPending}
        />
      )}
    </div>
  );
};
