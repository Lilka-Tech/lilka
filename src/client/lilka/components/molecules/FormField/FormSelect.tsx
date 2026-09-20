import * as React from 'react';
import { cn } from '@/client/lilka/lib/utils';
import { SELECT_CLASS } from '../inputStyle';

export interface FormSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  errorText?: string;
  fullWidth?: boolean;
  children: React.ReactNode;
}

export const FormSelect: React.FC<FormSelectProps> = ({
  label,
  helperText,
  errorText,
  id,
  fullWidth = true,
  className,
  children,
  ...selectProps
}) => {
  const generatedId = React.useId().replace(/:/g, '');
  const fieldId = id ?? `form-select-${generatedId}`;
  const isError = Boolean(errorText);
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = errorText ? `${fieldId}-error` : undefined;
  const describedBy = [selectProps['aria-describedby'], isError ? errorId : helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', fullWidth && 'w-full')}>
      {label ? (
        <label htmlFor={fieldId} className="min-w-0">
          <span className="block max-w-full text-[12px] font-semibold leading-5 text-[var(--lk-fg-2)] [overflow-wrap:anywhere]">{label}</span>
        </label>
      ) : null}
      <select {...selectProps} id={fieldId} aria-describedby={describedBy} aria-invalid={isError || undefined} className={cn(SELECT_CLASS, className)}>
        {children}
      </select>
      {helperText || errorText ? (
        <p
          id={isError ? errorId : helperId}
          role={isError ? 'alert' : undefined}
          className={cn('m-0 max-w-[65ch] text-[11.5px] leading-5 [overflow-wrap:anywhere]', isError ? 'text-[var(--lk-err)]' : 'text-[var(--lk-fg-3)]')}
        >
          {errorText || helperText}
        </p>
      ) : null}
    </div>
  );
};
