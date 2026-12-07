import * as React from 'react';
import { cn } from '@/client/lilka/lib/utils';
import { Stack } from '@/client/lilka/components/ui/layout';

export interface FormFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  errorText?: string;
  error?: boolean;
  fullWidth?: boolean;
}

export const FormField: React.FC<FormFieldProps> = ({ label, helperText, errorText, id, fullWidth = true, className, ...inputProps }) => {
  const generatedId = React.useId().replace(/:/g, '');
  const fieldId = id ?? `form-field-${generatedId}`;
  const isError = Boolean(errorText) || inputProps.error;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = errorText ? `${fieldId}-error` : undefined;
  const describedBy = [inputProps['aria-describedby'], isError ? errorId : helperId].filter(Boolean).join(' ') || undefined;
  const { style, error: _error, ...nativeInputProps } = inputProps;

  return (
    <Stack gap={8} className={cn('min-w-0', fullWidth && 'w-full')}>
      {label && (
        <label htmlFor={fieldId} className="min-w-0">
          <span className="block max-w-full text-[12px] font-semibold leading-5 text-[var(--lk-fg-2)] [overflow-wrap:anywhere]">{label}</span>
        </label>
      )}
      <input
        {...nativeInputProps}
        id={fieldId}
        aria-describedby={describedBy}
        aria-invalid={isError || undefined}
        className={cn(
          'min-h-0 min-w-0 rounded-[var(--lk-r-sm)] border bg-[var(--lk-bg-2)] px-2.5 text-[12px] leading-5 text-[var(--lk-fg)] outline-none transition-[border-color,box-shadow,background] duration-150 placeholder:text-[var(--lk-fg-4)] focus-visible:border-[var(--lk-accent)] focus-visible:ring-2 focus-visible:ring-[var(--lk-accent-ring)] disabled:cursor-not-allowed disabled:opacity-60',
          isError ? 'border-[var(--lk-err)] focus-visible:ring-[color-mix(in_oklab,var(--lk-err)_26%,transparent)]' : 'border-[var(--lk-border)]',
          className,
        )}
        style={{ height: 34, ...(style as React.CSSProperties | undefined) }}
      />
      {(helperText || errorText) && (
        <p
          id={isError ? errorId : helperId}
          role={isError ? 'alert' : undefined}
          className={cn('m-0 max-w-[65ch] text-[11px] leading-5 [overflow-wrap:anywhere]', isError ? 'text-[var(--lk-err)]' : 'text-[var(--lk-fg-3)]')}
        >
          {errorText || helperText}
        </p>
      )}
    </Stack>
  );
};
