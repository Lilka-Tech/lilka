import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext } from '@dnd-kit/sortable';
import type React from 'react';
import { useCallback, useState } from 'react';
import { Button } from '../../../atoms/Button/Button';
import { Typography } from '../../../atoms/Typography/Typography';
import { StepNode } from './StepNode';
import { type StepData, useWorkflowSteps } from './useWorkflowSteps';
import { WorkflowCanvas } from './WorkflowCanvas';
import './WorkflowBuilder.css';

interface WorkflowBuilderProps {
  agencyId: string;
  executingStepId?: string | null;
}

const ZOOM_MIN = 0.4;
const ZOOM_MAX = 1.5;
const ZOOM_STEP = 0.1;

export const WorkflowBuilder: React.FC<WorkflowBuilderProps> = ({ agencyId, executingStepId }) => {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StepData | null>(null);
  const [zoom, setZoom] = useState(0.85);

  const workflow = useWorkflowSteps(agencyId);

  const topLevelIds = workflow.columns.map((c) => c.parentStep.id);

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

  const zoomIn = () => setZoom((z) => Math.min(z + ZOOM_STEP, ZOOM_MAX));
  const zoomOut = () => setZoom((z) => Math.max(z - ZOOM_STEP, ZOOM_MIN));
  const zoomReset = () => setZoom(0.85);

  if (workflow.isLoading) {
    return (
      <div className="workflow-builder">
        <Typography variant="body" color="surface-variant">
          Carregando workflow...
        </Typography>
      </div>
    );
  }

  return (
    <div className="workflow-builder">
      <div className="workflow-builder__header">
        <Typography variant="title">Workflow</Typography>
        <div className="workflow-zoom-controls">
          <Button variant="ghost" size="sm" onClick={zoomOut} disabled={zoom <= ZOOM_MIN}>
            −
          </Button>
          <button type="button" className="zoom-label" onClick={zoomReset}>
            {Math.round(zoom * 100)}%
          </button>
          <Button variant="ghost" size="sm" onClick={zoomIn} disabled={zoom >= ZOOM_MAX}>
            +
          </Button>
        </div>
      </div>
      <div className="workflow-canvas-viewport">
        <div className="workflow-canvas-scaler" style={{ transform: `scale(${zoom})` }}>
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
              {activeStep && <StepNode id={activeStep.id} name={activeStep.name} isOverlay />}
            </DragOverlay>
          </DndContext>
        </div>
      </div>
    </div>
  );
};
