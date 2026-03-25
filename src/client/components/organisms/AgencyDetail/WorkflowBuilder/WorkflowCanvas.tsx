import React from 'react';
import type { WorkflowColumn, StepData } from './useWorkflowSteps';
import { StepNode } from './StepNode';
import { StepConnector } from './StepConnector';
import { AddStepButton } from './AddStepButton';

interface WorkflowCanvasProps {
  columns: WorkflowColumn[];
  selectedStepId: string | null;
  agents: { id: string; name: string }[];
  agencies: { id: string; name: string }[];
  onSelectStep: (id: string) => void;
  onAddSequential: (afterOrder: number, type: 'step' | 'subAgency') => void;
  onAddParallel: (parentId: string, type: 'step' | 'subAgency') => void;
  onDeleteStep: (id: string) => void;
}

export const WorkflowCanvas: React.FC<WorkflowCanvasProps> = ({
  columns,
  selectedStepId,
  agents,
  agencies,
  onSelectStep,
  onAddSequential,
  onAddParallel,
  onDeleteStep,
}) => {
  const getAgentName = (id?: string) => agents.find((a) => a.id === id)?.name;
  const getAgencyName = (id?: string) => agencies.find((a) => a.id === id)?.name;

  if (columns.length === 0) {
    return (
      <div className="workflow-canvas workflow-canvas--empty">
        <div className="workflow-empty-state">
          <AddStepButton direction="right" onAdd={(type) => onAddSequential(-1, type)} />
          <span className="workflow-empty-text">Adicione o primeiro step</span>
        </div>
      </div>
    );
  }

  return (
    <div className="workflow-canvas">
      {columns.map((col, i) => (
        <React.Fragment key={col.parentStep.id}>
          {i > 0 && <StepConnector />}
          <div className="step-column">
            <StepNode
              id={col.parentStep.id}
              name={col.parentStep.name}
              isSelected={selectedStepId === col.parentStep.id}
              isDraggable
              agentName={getAgentName(col.parentStep.agentId)}
              agencyName={getAgencyName(col.parentStep.subAgencyId)}
              reexecutions={col.parentStep.numberOfReexecutions}
              onClick={() => onSelectStep(col.parentStep.id)}
              onDelete={() => onDeleteStep(col.parentStep.id)}
            />
            {col.parallelSteps.map((ps) => (
              <StepNode
                key={ps.id}
                id={ps.id}
                name={ps.name}
                isParallel
                isSelected={selectedStepId === ps.id}
                agentName={getAgentName(ps.agentId)}
                agencyName={getAgencyName(ps.subAgencyId)}
                reexecutions={ps.numberOfReexecutions}
                onClick={() => onSelectStep(ps.id)}
                onDelete={() => onDeleteStep(ps.id)}
              />
            ))}
            <AddStepButton
              direction="below"
              onAdd={(type) => onAddParallel(col.parentStep.id, type)}
            />
          </div>
        </React.Fragment>
      ))}
      <StepConnector />
      <div className="workflow-end-add">
        <AddStepButton
          direction="right"
          onAdd={(type) => onAddSequential(columns[columns.length - 1].parentStep.order, type)}
        />
      </div>
    </div>
  );
};
