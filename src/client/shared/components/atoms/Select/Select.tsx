import type React from 'react';
import './Select.css';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  fullWidth?: boolean;
}

export const Select: React.FC<SelectProps> = ({ className = '', fullWidth, ...props }) => {
  const classNames = ['lilka-select', fullWidth ? 'select-full' : '', className];
  return <select className={classNames.filter(Boolean).join(' ')} {...props} />;
};
