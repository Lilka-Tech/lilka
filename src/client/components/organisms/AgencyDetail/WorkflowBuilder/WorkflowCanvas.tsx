import React, { useState } from 'react';
import { Icon } from '../../../atoms/Icon/Icon';
import { AddStepButton } from './AddStepButton';
import { StepConnector } from './StepConnector';
import { StepNode } from './StepNode';
import type { StepData, WorkflowColumn } from './useWorkflowSteps';

interface WorkflowCanvasProps {
  columns: WorkflowColumn[];
  selectedStepId: string | null;
  executingStepId?: string | null;
  agents: { id: string; name: string }[];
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
      subAgencyId?: string;
      numberOfReexecutions?: number;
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
  const [subAgencySelectStepId, setSubAgencySelectStepId] = useState<string | null>(null);

  const getAgentName = (id?: string) => agents.find((a) => a.id === id)?.name;
  const getAgencyName = (id?: string) => agencies.find((a) => a.id === id)?.name;
  const filteredAgencies = agencies.filter((a) => a.id !== agencyId);

  const isSubAgencyStep = (step: StepData) => !!step.subAgencyId;

  const renderStepNode = (
    step: StepData,
    opts: { isDraggable?: boolean; isEntrypoint?: boolean; isOutput?: boolean; isParallel?: boolean } = {},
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
      agentId={step.agentId}
      subAgencyId={step.subAgencyId}
      agentName={getAgentName(step.agentId)}
      agencyName={getAgencyName(step.subAgencyId)}
      reexecutions={step.numberOfReexecutions}
      agents={agents}
      agencies={filteredAgencies}
      isPending={isPending}
      onClick={() => onSelectStep(selectedStepId === step.id ? null : step.id)}
      onDelete={() => onDeleteStep(step.id)}
      onUpdate={(data) => onUpdateStep(step.id, data)}
    />
  );

  const handleSubAgencySelect = (stepId: string, selectedAgencyId: string) => {
    onSetSubAgency(stepId, selectedAgencyId);
    setSubAgencySelectStepId(null);
  };

  const renderSubAgencyChip = (step: StepData) => {
    if (!step.subAgencyId) return null;
    const agencyName = getAgencyName(step.subAgencyId);

    if (subAgencySelectStepId === step.id) {
      return renderSubAgencySelect(step.id);
    }

    return (
      <div className="sub-agency-chip" onClick={() => setSubAgencySelectStepId(step.id)}>
        <span className="sub-agency-chip__name">{agencyName || 'Sub-agência'}</span>
        <button
          type="button"
          className="sub-agency-chip__remove"
          onClick={(e) => {
            e.stopPropagation();
            onClearSubAgency(step.id);
          }}
        >
          {'\u2715'}
        </button>
      </div>
    );
  };

  const renderSubAgencySelect = (stepId: string) => (
    <div className="sub-agency-select-inline">
      <select
        className="sub-agency-select"
        defaultValue=""
        onChange={(e) => {
          if (e.target.value) handleSubAgencySelect(stepId, e.target.value);
        }}
        onBlur={() => {
          // Delay closing so onChange can fire first when user picks an option
          setTimeout(() => setSubAgencySelectStepId(null), 150);
        }}
        autoFocus
      >
        <option value="" disabled>
          Selecione agência...
        </option>
        {filteredAgencies.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </div>
  );

  const DISABLED_MSG =
    'Para criar step paralelo ou sub-agência, crie steps que não sejam entry ou output';

  const renderBelowButton = (col: WorkflowColumn, isFirst: boolean, isLast: boolean) => {
    if (isFirst || isLast) {
      return (
        <AddStepButton
          direction="below"
          onAdd={() => {}}
          disabled
          disabledMessage={DISABLED_MSG}
        />
      );
    }

    const step = col.parentStep;
    const hasParallels = col.parallelSteps.length > 0;
    const hasSubAgency = !!step.subAgencyId;

    if (hasSubAgency) {
      const agName = getAgencyName(step.subAgencyId);
      return (
        <div className="sub-agency-group">
          <div className="parallel-group__label">Sub-agência</div>
          <div className="parallel-group__steps">
            <div className="sub-agency-node" onClick={() => onSelectStep(step.id)}>
              <div className="sub-agency-node__header">
                <span className="sub-agency-node__drag-icon">
                  <Icon name="menu" size={12} />
                </span>
                <span className="sub-agency-node__name">{agName || 'Sub-agência'}</span>
                <button
                  type="button"
                  className="sub-agency-node__remove"
                  onClick={(e) => { e.stopPropagation(); onClearSubAgency(step.id); }}
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
              <div className="sub-agency-node__subtitle">{step.name}</div>
            </div>
          </div>
        </div>
      );
    }

    if (subAgencySelectStepId === step.id) return renderSubAgencySelect(step.id);

    if (hasParallels) {
      return (
        <AddStepButton
          direction="below"
          onAdd={() => onAddParallel(step.id)}
          onSelectSubAgency={() => setSubAgencySelectStepId(step.id)}
          label="+"
        />
      );
    }

    return (
      <AddStepButton
        direction="below"
        onAdd={() => onAddParallel(step.id)}
        onSelectSubAgency={() => setSubAgencySelectStepId(step.id)}
      />
    );
  };

  if (columns.length === 0) {
    return (
      <div className="workflow-canvas workflow-canvas--empty">
        <div className="workflow-empty-state">
          <AddStepButton direction="right" onAdd={() => onAddSequential(-1)} />
          <span className="workflow-empty-text">Adicione o primeiro step</span>
        </div>
      </div>
    );
  }

  return (
    <div className="workflow-canvas">
      {columns.map((col, i) => {
        const hasParallels = col.parallelSteps.length > 0;
        const isFirst = i === 0;
        const isLast = i === columns.length - 1;

        const hasSubAgency = !!col.parentStep.subAgencyId;

        return (
          <React.Fragment key={col.parentStep.id}>
            {i > 0 && <StepConnector />}
            <div className={`step-column ${(hasParallels || hasSubAgency) ? 'step-column--has-parallels' : ''}`}>
              {hasParallels ? (
                <>
                  {renderStepNode(col.parentStep, {
                    isDraggable: !isFirst,
                    isEntrypoint: isFirst,
                    isOutput: isLast && columns.length > 1,
                  })}
                  <div className="parallel-group">
                    <div className="parallel-group__label">Paralelo</div>
                    <div className="parallel-group__steps">
                      {col.parallelSteps.map((ps) => renderStepNode(ps, { isParallel: true }))}
                    </div>
                    {renderBelowButton(col, isFirst, isLast)}
                  </div>
                </>
              ) : (
                <>
                  {renderStepNode(col.parentStep, {
                    isDraggable: !isFirst,
                    isEntrypoint: isFirst,
                    isOutput: isLast && columns.length > 1,
                  })}
                  {renderBelowButton(col, isFirst, isLast)}
                </>
              )}
            </div>
          </React.Fragment>
        );
      })}
      <StepConnector />
      <div className="workflow-end-add">
        <AddStepButton
          direction="right"
          onAdd={() => onAddSequential(columns[columns.length - 1].parentStep.order)}
        />
      </div>
    </div>
  );
};
