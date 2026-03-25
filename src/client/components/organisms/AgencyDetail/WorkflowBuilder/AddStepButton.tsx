import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import './AddStepButton.css';

interface AddStepButtonProps {
  direction: 'right' | 'below';
  onAdd: (type: 'step' | 'subAgency') => void;
}

export const AddStepButton: React.FC<AddStepButtonProps> = ({ direction, onAdd }) => {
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

  const handleSelect = (type: 'step' | 'subAgency') => {
    onAdd(type);
    setIsOpen(false);
  };

  return (
    <div ref={ref} className={`add-step-btn-wrapper add-step-btn-wrapper--${direction}`}>
      <button
        type="button"
        className="add-step-btn"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Adicionar step"
      >
        +
      </button>
      {isOpen && (
        <div className="add-step-dropdown">
          <button
            type="button"
            className="add-step-option"
            onClick={() => handleSelect('step')}
          >
            Step
          </button>
          <button
            type="button"
            className="add-step-option"
            onClick={() => handleSelect('subAgency')}
          >
            Sub-agência
          </button>
        </div>
      )}
    </div>
  );
};
