import { forwardRef, type InputHTMLAttributes } from 'react';
import './Input.css';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
  fullWidth?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', error, fullWidth, ...props }, ref) => {
    const classNames = [
      'lilka-input',
      error ? 'input-error' : '',
      fullWidth ? 'input-full' : '',
      className,
    ];
    return <input ref={ref} className={classNames.filter(Boolean).join(' ')} {...props} />;
  },
);
Input.displayName = 'Input';
