import { type ButtonHTMLAttributes, forwardRef } from 'react';
import './Button.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'cancel' | 'edit';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'primary', size = 'md', fullWidth, children, ...props }, ref) => {
    const classNames = [
      'lilka-btn',
      `btn-var-${variant}`,
      `btn-size-${size}`,
      fullWidth ? 'btn-full' : '',
      className,
    ];
    return (
      <button ref={ref} className={classNames.filter(Boolean).join(' ')} {...props}>
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
