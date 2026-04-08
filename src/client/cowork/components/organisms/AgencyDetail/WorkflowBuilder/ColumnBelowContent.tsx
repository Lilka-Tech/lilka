import type React from 'react';
import { useState } from 'react';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { AddStepButton } from './AddStepButton';
import type { StepData, WorkflowColumn } from './useWorkflowSteps';

interface ColumnBelowContentProps {
  column: WorkflowColumn;
  isFirst: boolean;
  isLast: boolean;
  agencies: { id: string; name: string }[];
  onAddParallel: (parentId: string) => void;
  onSelectStep: (id: string | null) => void;
  onSetSubAgency: (stepId: string, agencyId: string) => void;
  onClearSubAgency: (stepId: string) => void;
  getAgencyName: (id?: string) => string | undefined;
}

const DISABLED_MSG =
  'Para criar step paralelo ou sub-agência, crie steps que não sejam entry ou output';

const SubAgencySelect: React.FC<{
  stepId: string;
  agencies: { id: string; name: string }[];
  onSelect: (stepId: string, agencyId: string) => void;
  onClose: () => void;
}> = ({ stepId, agencies, onSelect, onClose }) => (
  <div className="sub-agency-select-inline">
    <select
      className="sub-agency-select"
      defaultValue=""
      onChange={(e) => {
        if (e.target.value) onSelect(stepId, e.target.value);
      }}
      onBlur={() => {
        // Delay closing so onChange can fire first when user picks an option
        setTimeout(() => onClose(), 150);
      }}
      autoFocus
    >
      <option value="" disabled>
        Selecione agência...
      </option>
      {agencies.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  </div>
);

export const ColumnBelowContent: React.FC<ColumnBelowContentProps> = ({
  column,
  isFirst,
  isLast,
  agencies,
  onAddParallel,
  onSelectStep,
  onSetSubAgency,
  onClearSubAgency,
  getAgencyName,
}) => {
  const [subAgencySelectStepId, setSubAgencySelectStepId] = useState<string | null>(null);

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

  const step = column.parentStep;
  const hasParallels = column.parallelSteps.length > 0;

  const handleSubAgencySelect = (stepId: string, selectedAgencyId: string) => {
    onSetSubAgency(stepId, selectedAgencyId);
    setSubAgencySelectStepId(null);
  };

  if (subAgencySelectStepId === step.id) {
    return (
      <SubAgencySelect
        stepId={step.id}
        agencies={agencies}
        onSelect={handleSubAgencySelect}
        onClose={() => setSubAgencySelectStepId(null)}
      />
    );
  }

  if (hasParallels) {
    return (
      <div className="add-step-btn-wrapper add-step-btn-wrapper--below">
        <button
          type="button"
          className="add-step-btn add-step-btn--text"
          onClick={() => onAddParallel(step.id)}
          aria-label="Adicionar step paralelo"
        >
          +
        </button>
      </div>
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
