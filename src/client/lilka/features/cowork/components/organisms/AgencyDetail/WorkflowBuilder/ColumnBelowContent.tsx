import type React from 'react';
import { useState } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import {
  ADD_STEP_BTN_BASE,
  ADD_STEP_BTN_TEXT,
  ADD_STEP_WRAPPER_BASE,
  ADD_STEP_WRAPPER_BELOW,
  AddStepButton,
} from './AddStepButton';
import type { WorkflowColumn } from './useWorkflowSteps';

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

const subAgencySelect = cn(
  'w-full min-w-[160px] bg-[var(--surface-container-high)]',
  'border border-[var(--outline-variant)] rounded-sm',
  'px-[var(--spacing-2)] py-[var(--spacing-1-5)]',
  'text-[var(--on-surface)] text-xs font-[var(--font-family-base)]',
  'focus:outline-none focus:border-[hsl(var(--accent))]',
);

const SubAgencySelect: React.FC<{
  stepId: string;
  agencies: { id: string; name: string }[];
  onSelect: (stepId: string, agencyId: string) => void;
  onClose: () => void;
}> = ({ stepId, agencies, onSelect, onClose }) => (
  <div className="mt-[var(--spacing-2)]">
    <select
      className={subAgencySelect}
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
      <AddStepButton direction="below" onAdd={() => {}} disabled disabledMessage={DISABLED_MSG} />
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
      <div className={cn(ADD_STEP_WRAPPER_BASE, ADD_STEP_WRAPPER_BELOW)}>
        <button
          type="button"
          className={cn(ADD_STEP_BTN_BASE, ADD_STEP_BTN_TEXT)}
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
