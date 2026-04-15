import React from 'react';
import { cn } from '@/client/lilka/lib/utils';
import { AddStepButton } from './AddStepButton';
import { ColumnBelowContent } from './ColumnBelowContent';
import { StepConnector } from './StepConnector';
import { StepNode } from './StepNode';
import type { StepData, WorkflowColumn } from './useWorkflowSteps';

const canvasBase = 'flex flex-row items-start p-[var(--spacing-8)] gap-0 min-h-[200px]';
const canvasEmpty = 'justify-center items-center';
const emptyState = 'flex flex-col items-center gap-[var(--spacing-3)]';
const emptyText = 'text-sm text-[var(--on-surface-variant)]';
const stepColumn = 'group/step-column flex flex-col gap-[var(--spacing-2)] items-center relative';
const stepColumnWithParallels = 'mb-[60px] !gap-0';
const parallelGroup = cn(
  'group/parallel-group absolute top-full left-0 right-0 mt-[10px]',
  'border border-dashed border-[rgba(96,165,250,0.4)]',
  'rounded-[var(--radius-lg)] p-[var(--spacing-2)]',
  'bg-[var(--surface-container-lowest)] z-[5] box-border',
  "before:content-[''] before:absolute before:bottom-full before:left-1/2 before:-translate-x-1/2",
  'before:w-0.5 before:h-[10px] before:bg-[rgba(96,165,250,0.5)]',
);
const parallelGroupSteps =
  'flex flex-col gap-[var(--spacing-2)] items-stretch [&>*]:min-w-0 [&>*]:max-w-none [&>*]:w-auto';
const workflowEndAdd = 'group/workflow-end-add flex items-start pt-3';

interface WorkflowCanvasProps {
  columns: WorkflowColumn[];
  selectedStepId: string | null;
  executingStepId?: string | null;
  agents: {
    id: string;
    name: string;
    inputModalities?: string[] | null;
    outputModalities?: string[] | null;
  }[];
  agencies: { id: string; name: string }[];
  onSelectStep: (id: string | null) => void;
  onAddSequential: (afterOrder: number) => void;
  onAddParallel: (parentId: string) => void;
  onDeleteStep: (id: string) => void;
  onUpdateStep: (
    id: string,
    data: {
      name?: string;
      description?: string;
      agentId?: string;
      subAgencyId?: string | null;
      numberOfReexecutions?: number;
      isQualityGate?: boolean;
      returnToStepId?: string;
      maxRetries?: number;
    },
  ) => void;
  onSetSubAgency: (stepId: string, agencyId: string) => void;
  onClearSubAgency: (stepId: string) => void;
  isPending: boolean;
  agencyId: string;
}

export const WorkflowCanvas: React.FC<WorkflowCanvasProps> = ({
  columns,
  selectedStepId,
  executingStepId,
  agents,
  agencies,
  onSelectStep,
  onAddSequential,
  onAddParallel,
  onDeleteStep,
  onUpdateStep,
  onSetSubAgency,
  onClearSubAgency,
  isPending,
  agencyId,
}) => {
  const getAgentName = (id?: string) => agents.find((a) => a.id === id)?.name;
  const getAgencyName = (id?: string) => agencies.find((a) => a.id === id)?.name;
  const getAgentModalities = (id?: string) => {
    const agent = agents.find((a) => a.id === id);
    return {
      input: agent?.inputModalities ?? null,
      output: agent?.outputModalities ?? null,
    };
  };
  const filteredAgencies = agencies.filter((a) => a.id !== agencyId);

  const allSteps = columns.map((c) => c.parentStep);

  const isSubAgencyStep = (step: StepData) => !!step.subAgencyId;

  const renderStepNode = (
    step: StepData,
    opts: {
      isDraggable?: boolean;
      isEntrypoint?: boolean;
      isOutput?: boolean;
      isParallel?: boolean;
      hasParallels?: boolean;
    } = {},
  ) => (
    <StepNode
      key={step.id}
      id={step.id}
      name={step.name}
      isSubAgency={isSubAgencyStep(step)}
      isSelected={selectedStepId === step.id}
      isEntrypoint={opts.isEntrypoint}
      isOutput={opts.isOutput}
      isExecuting={executingStepId === step.id}
      isDraggable={opts.isDraggable}
      isParallel={opts.isParallel}
      hasParallels={opts.hasParallels}
      agentId={step.agentId}
      subAgencyId={step.subAgencyId}
      agentName={getAgentName(step.agentId)}
      agencyName={getAgencyName(step.subAgencyId)}
      agentInputModalities={getAgentModalities(step.agentId).input}
      agentOutputModalities={getAgentModalities(step.agentId).output}
      reexecutions={step.numberOfReexecutions}
      isQualityGate={step.isQualityGate}
      returnToStepName={
        step.returnToStepId ? allSteps.find((s) => s.id === step.returnToStepId)?.name : undefined
      }
      maxRetries={step.maxRetries}
      agents={agents}
      agencies={filteredAgencies}
      isPending={isPending}
      onClick={() => onSelectStep(selectedStepId === step.id ? null : step.id)}
      onDelete={() => onDeleteStep(step.id)}
      onUpdate={(data) => onUpdateStep(step.id, data)}
    />
  );

  if (columns.length === 0) {
    return (
      <div className={cn(canvasBase, canvasEmpty)}>
        <div className={emptyState}>
          <AddStepButton direction="right" onAdd={() => onAddSequential(-1)} />
          <span className={emptyText}>Adicione o primeiro step</span>
        </div>
      </div>
    );
  }

  return (
    <div className={canvasBase}>
      {columns.map((col, i) => {
        const hasParallels = col.parallelSteps.length > 0;
        const isFirst = i === 0;
        const isLast = i === columns.length - 1;

        return (
          <React.Fragment key={col.parentStep.id}>
            {i > 0 && <StepConnector />}
            <div
              className={cn(
                stepColumn,
                hasParallels && !isFirst && !isLast && stepColumnWithParallels,
              )}
            >
              {hasParallels ? (
                <>
                  {renderStepNode(col.parentStep, {
                    isDraggable: !isFirst,
                    isEntrypoint: isFirst,
                    isOutput: isLast && columns.length > 1,
                    hasParallels: true,
                  })}
                  <div className={parallelGroup}>
                    <div className={parallelGroupSteps}>
                      {col.parallelSteps.map((ps) => renderStepNode(ps, { isParallel: true }))}
                    </div>
                    <ColumnBelowContent
                      column={col}
                      isFirst={isFirst}
                      isLast={isLast}
                      agencies={filteredAgencies}
                      onAddParallel={onAddParallel}
                      onSelectStep={onSelectStep}
                      onSetSubAgency={onSetSubAgency}
                      onClearSubAgency={onClearSubAgency}
                      getAgencyName={getAgencyName}
                    />
                  </div>
                </>
              ) : (
                <>
                  {renderStepNode(col.parentStep, {
                    isDraggable: !isFirst,
                    isEntrypoint: isFirst,
                    isOutput: isLast && columns.length > 1,
                  })}
                  <ColumnBelowContent
                    column={col}
                    isFirst={isFirst}
                    isLast={isLast}
                    agencies={filteredAgencies}
                    onAddParallel={onAddParallel}
                    onSelectStep={onSelectStep}
                    onSetSubAgency={onSetSubAgency}
                    onClearSubAgency={onClearSubAgency}
                    getAgencyName={getAgencyName}
                  />
                </>
              )}
            </div>
          </React.Fragment>
        );
      })}
      <StepConnector />
      <div className={workflowEndAdd}>
        <AddStepButton
          direction="right"
          onAdd={() => onAddSequential(columns[columns.length - 1].parentStep.order)}
        />
      </div>
    </div>
  );
};
