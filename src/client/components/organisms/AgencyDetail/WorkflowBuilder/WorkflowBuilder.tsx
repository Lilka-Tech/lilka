import type React from 'react';
import { useState } from 'react';
import {
  DndContext,
  closestCenter,
  DragOverlay,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { Typography } from '../../../atoms/Typography/Typography';
import { useWorkflowSteps, type StepData } from './useWorkflowSteps';
import { WorkflowCanvas } from './WorkflowCanvas';
import { StepNode } from './StepNode';
import { StepEditPanel } from './StepEditPanel';
import './WorkflowBuilder.css';

interface WorkflowBuilderProps {
  agencyId: string;
}

export const WorkflowBuilder: React.FC<WorkflowBuilderProps> = ({ agencyId }) => {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StepData | null>(null);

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
    if (confirm('Excluir este step?')) {
      workflow.deleteStep(id);
      if (selectedStepId === id) setSelectedStepId(null);
    }
  };

  const selectedStep = workflow.columns
    .flatMap((c) => [c.parentStep, ...c.parallelSteps])
    .find((s) => s.id === selectedStepId);

  if (workflow.isLoading) {
    return (
      <div className="workflow-builder">
        <Typography variant="body" color="surface-variant">Carregando workflow...</Typography>
      </div>
    );
  }

  return (
    <div className="workflow-builder">
      <div className="workflow-builder__header">
        <Typography variant="title">Workflow</Typography>
      </div>
      <DndContext
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={topLevelIds} strategy={horizontalListSortingStrategy}>
          <WorkflowCanvas
            columns={workflow.columns}
            selectedStepId={selectedStepId}
            agents={workflow.agents}
            agencies={workflow.agencies}
            onSelectStep={setSelectedStepId}
            onAddSequential={workflow.addSequentialStep}
            onAddParallel={workflow.addParallelStep}
            onDeleteStep={handleDeleteStep}
          />
        </SortableContext>
        <DragOverlay>
          {activeStep && (
            <StepNode id={activeStep.id} name={activeStep.name} isOverlay />
          )}
        </DragOverlay>
      </DndContext>
      {selectedStep && (
        <StepEditPanel
          step={selectedStep}
          agents={workflow.agents}
          agencies={workflow.agencies.filter((a) => a.id !== agencyId)}
          onUpdate={(data) => workflow.updateStep(selectedStep.id, data)}
          onClose={() => setSelectedStepId(null)}
          isPending={workflow.isPending}
        />
      )}
    </div>
  );
};
