import type React from 'react';
import { Icon } from '@/client/shared/components/atoms/Icon';
import './CommandInputMolecule.css';

export interface CommandInputMoleculeProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  onEnter?: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
}

export const CommandInputMolecule: React.FC<CommandInputMoleculeProps> = ({
  value,
  onChange,
  placeholder = 'Type a command...',
  onEnter,
  autoFocus,
  disabled,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onEnter) {
      onEnter();
    }
  };

  return (
    <div className="lilka-cmd-input-wrapper">
      <Icon name="search" className="cmd-icon" size={24} />
      <input
        className="cmd-input"
        value={value}
        onChange={onChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoFocus={autoFocus}
        disabled={disabled}
      />
      {value && <div className="cmd-shortcut">↵</div>}
    </div>
  );
};
