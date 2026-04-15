import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/client/lilka/lib/utils';

interface AddStepButtonProps {
  direction: 'right' | 'below';
  onAdd: () => void;
  onSelectSubAgency?: () => void;
  label?: string;
  hideSubAgency?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
}

export const ADD_STEP_WRAPPER_BASE = 'relative flex items-center justify-center';
export const ADD_STEP_WRAPPER_RIGHT = 'self-start mt-3';
export const ADD_STEP_WRAPPER_BELOW = 'mt-[var(--spacing-2)]';

const wrapperBase = ADD_STEP_WRAPPER_BASE;
const wrapperRight = ADD_STEP_WRAPPER_RIGHT;
const wrapperBelow = ADD_STEP_WRAPPER_BELOW;

export const ADD_STEP_BTN_BASE = cn(
  'flex items-center justify-center rounded-full cursor-pointer',
  'w-7 h-7 border-2 border-dashed border-[var(--outline-variant)]',
  'bg-[var(--surface-container)] text-[var(--on-surface-variant)]',
  'text-lg font-light opacity-40',
  'transition-[opacity,border-color,color] duration-150',
  'hover:opacity-100 hover:border-[var(--secondary-container)] hover:text-[var(--secondary-container)]',
  'group-hover/step-column:opacity-100 group-hover/parallel-group:opacity-100 group-hover/workflow-end-add:opacity-100',
);

export const ADD_STEP_BTN_TEXT = cn(
  'w-auto h-auto rounded-sm border border-dashed px-[var(--spacing-2)] py-[var(--spacing-1)]',
  'text-xs font-normal',
);

const btnBase = ADD_STEP_BTN_BASE;
const btnText = ADD_STEP_BTN_TEXT;

const btnDisabled =
  'opacity-30 cursor-not-allowed hover:opacity-30 hover:border-[var(--outline-variant)] hover:text-[var(--on-surface-variant)]';

const dropdown = cn(
  'absolute top-full left-1/2 -translate-x-1/2 mt-[var(--spacing-1)]',
  'bg-[var(--surface-container-high)] border border-[var(--outline-variant)]',
  'rounded-[var(--radius-md)] overflow-hidden z-10 min-w-[120px]',
  'shadow-[0_4px_12px_rgba(0,0,0,0.3)]',
);

const option = cn(
  'block w-full text-left px-[var(--spacing-3)] py-[var(--spacing-2)]',
  'bg-transparent border-0 text-[var(--on-surface)] cursor-pointer',
  'text-sm transition-colors duration-100',
  'hover:bg-[var(--surface-container-highest)]',
);

export const AddStepButton: React.FC<AddStepButtonProps> = ({
  direction,
  onAdd,
  onSelectSubAgency,
  label,
  hideSubAgency = false,
  disabled = false,
  disabledMessage,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  // "right" buttons — simple click, no dropdown
  if (direction === 'right') {
    return (
      <div className={cn(wrapperBase, wrapperRight)}>
        <button
          type="button"
          className={btnBase}
          onClick={() => onAdd()}
          aria-label="Adicionar step"
        >
          +
        </button>
      </div>
    );
  }

  if (disabled) {
    return (
      <div className={cn(wrapperBase, wrapperBelow)} title={disabledMessage}>
        <button type="button" className={cn(btnBase, btnText, btnDisabled)} disabled>
          {label || '+ Opções'}
        </button>
      </div>
    );
  }

  // "below" buttons — dropdown with Paralelizar / Sub-agência
  const handleParallel = () => {
    onAdd();
    setIsOpen(false);
  };

  const handleSubAgency = () => {
    onSelectSubAgency?.();
    setIsOpen(false);
  };

  return (
    <div ref={ref} className={cn(wrapperBase, wrapperBelow)}>
      <button
        type="button"
        className={cn(btnBase, btnText)}
        onClick={() => setIsOpen(!isOpen)}
        aria-label={label || 'Adicionar'}
      >
        {label || '+ Opções'}
      </button>
      {isOpen && (
        <div className={dropdown}>
          <button type="button" className={option} onClick={handleParallel}>
            Paralelizar
          </button>
          {!hideSubAgency && (
            <button type="button" className={option} onClick={handleSubAgency}>
              Sub-agência
            </button>
          )}
        </div>
      )}
    </div>
  );
};
