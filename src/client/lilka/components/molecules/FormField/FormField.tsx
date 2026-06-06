import * as React from 'react';
import { Input, type InputProps } from '@/client/lilka/components/ui/input';
import { cn } from '@/client/lilka/lib/utils';
import { Typography } from '../../ui/typography';

export interface FormFieldProps extends InputProps {
  label?: string;
  helperText?: string;
  errorText?: string;
}

export const FormField: React.FC<FormFieldProps> = ({ label, helperText, errorText, id, fullWidth = true, className, ...inputProps }) => {
  const generatedId = React.useId().replace(/:/g, '');
  const fieldId = id ?? `form-field-${generatedId}`;
  const isError = Boolean(errorText) || inputProps.error;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = errorText ? `${fieldId}-error` : undefined;
  const describedBy = [inputProps['aria-describedby'], isError ? errorId : helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex min-w-0 flex-col gap-[var(--spacing-2)] mb-[var(--spacing-4)]', fullWidth && 'w-full')}>
      {label && (
        <label htmlFor={fieldId} className="min-w-0">
          <Typography variant="label" className="block max-w-full [overflow-wrap:anywhere] text-[var(--on-surface-variant)]">
            {label}
          </Typography>
        </label>
      )}
      <Input
        {...inputProps}
        id={fieldId}
        fullWidth={fullWidth}
        error={isError}
        aria-describedby={describedBy}
        aria-invalid={isError || undefined}
        className={cn('min-h-11 min-w-0 [overflow-wrap:anywhere]', className)}
      />
      {(helperText || errorText) && (
        <Typography
          id={isError ? errorId : helperId}
          variant="body"
          color={isError ? 'error' : 'surface-variant'}
          role={isError ? 'alert' : undefined}
          className="mt-[var(--spacing-1)] max-w-[65ch] [overflow-wrap:anywhere] text-xs leading-5"
        >
          {errorText || helperText}
        </Typography>
      )}
    </div>
  );
};
