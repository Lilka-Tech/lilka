import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import './AddStepButton.css';

interface AddStepButtonProps {
  direction: 'right' | 'below';
  onAdd: () => void;
  onSelectSubAgency?: () => void;
  label?: string;
  hideSubAgency?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
}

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
      <div className="add-step-btn-wrapper add-step-btn-wrapper--right">
        <button
          type="button"
          className="add-step-btn"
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
      <div className="add-step-btn-wrapper add-step-btn-wrapper--below">
        <button
          type="button"
          className="add-step-btn add-step-btn--text add-step-btn--disabled"
          title={disabledMessage}
          disabled
        >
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
    <div ref={ref} className="add-step-btn-wrapper add-step-btn-wrapper--below">
      <button
        type="button"
        className="add-step-btn add-step-btn--text"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={label || 'Adicionar'}
      >
        {label || '+ Opções'}
      </button>
      {isOpen && (
        <div className="add-step-dropdown add-step-dropdown--below">
          <button type="button" className="add-step-option" onClick={handleParallel}>
            Paralelizar
          </button>
          {!hideSubAgency && (
            <button type="button" className="add-step-option" onClick={handleSubAgency}>
              Sub-agência
            </button>
          )}
        </div>
      )}
    </div>
  );
};
