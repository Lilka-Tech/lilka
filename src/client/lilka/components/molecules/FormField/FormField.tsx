import type React from 'react';
import { Input, type InputProps } from '@/client/lilka/components/ui/input';
import { Typography } from '../../atoms/Typography/Typography';
import './FormField.css';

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
    <div className={`lilka-form-field ${fullWidth ? 'field-full' : ''}`}>
      {label && (
        <label htmlFor={id}>
          <Typography variant="label" className="field-label">
            {label}
          </Typography>
        </label>
      )}
      <Input id={id} fullWidth={fullWidth} error={isError} {...inputProps} />
      {(helperText || errorText) && (
        <Typography
          variant="body"
          color={isError ? 'error' : 'surface-variant'}
          className="field-hint"
        >
          {errorText || helperText}
        </Typography>
      )}
    </div>
  );
};
