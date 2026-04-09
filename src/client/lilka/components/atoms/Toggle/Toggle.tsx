import type React from 'react';
import { Typography } from '../Typography/Typography';
import './Toggle.css';

export interface ToggleProps {
  checked: boolean;
  onChange: () => void;
  label?: string;
  size?: 'sm' | 'md';
}

export const Toggle: React.FC<ToggleProps> = ({ checked, onChange, label, size = 'md' }) => {
  return (
    <div className="lilka-toggle-wrap">
      <button
        type="button"
        className={`lilka-toggle toggle-${size} ${checked ? 'on' : ''}`}
        onClick={onChange}
        role="switch"
        aria-checked={checked}
      >
        <span className="lilka-toggle-knob" />
      </button>
      {label && (
        <Typography variant="body" color="surface-variant" className="lilka-toggle-label">
          {label}
        </Typography>
      )}
    </div>
  );
};
