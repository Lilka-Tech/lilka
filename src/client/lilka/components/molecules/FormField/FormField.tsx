import type React from 'react';
import { Input, type InputProps } from '@/client/lilka/components/ui/input';
import { cn } from '@/client/lilka/lib/utils';
import { Typography } from '../../atoms/typography';

export interface FormFieldProps extends InputProps {
  label?: string;
  helperText?: string;
  errorText?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  helperText,
  errorText,
  id,
  fullWidth = true,
  ...inputProps
}) => {
  const isError = Boolean(errorText) || inputProps.error;

  return (
    <div
      className={cn(
        'flex flex-col gap-[var(--spacing-2)] mb-[var(--spacing-4)]',
        fullWidth && 'w-full',
      )}
    >
      {label && (
        <label htmlFor={id}>
          <Typography variant="label" className="text-[var(--on-surface-variant)]">
            {label}
          </Typography>
        </label>
      )}
      <Input id={id} fullWidth={fullWidth} error={isError} {...inputProps} />
      {(helperText || errorText) && (
        <Typography
          variant="body"
          color={isError ? 'error' : 'surface-variant'}
          className="text-xs mt-[var(--spacing-1)]"
        >
          {errorText || helperText}
        </Typography>
      )}
    </div>
  );
};
