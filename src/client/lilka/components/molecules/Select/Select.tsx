import type React from 'react';
import {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Select as UISelect,
} from '@/client/lilka/components/ui/select';
import { cn } from '@/client/lilka/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  options: SelectOption[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  id?: string;
  name?: string;
}

/**
 * Thin molecule wrapping shadcn/ui Select with an `options` array API.
 * Radix Select does not allow empty-string item values, so options with
 * `value === ''` become the placeholder hint and are omitted from items.
 */
export const Select: React.FC<SelectProps> = ({
  options,
  value,
  onValueChange,
  placeholder,
  disabled,
  fullWidth,
  className,
  triggerClassName,
  contentClassName,
  id,
  name,
}) => {
  const emptyOption = options.find((o) => o.value === '');
  const placeholderText = placeholder ?? emptyOption?.label;
  const items = options.filter((o) => o.value !== '');

  // Radix Select treats empty string as "no value". Map '' -> undefined for the
  // controlled value so the placeholder renders correctly.
  const safeValue = value === '' ? undefined : value;

  return (
    <UISelect value={safeValue} onValueChange={onValueChange} disabled={disabled} name={name}>
      <SelectTrigger id={id} className={cn(fullWidth && 'w-full', className, triggerClassName)}>
        <SelectValue placeholder={placeholderText} />
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        {items.map((opt) => (
          <SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </UISelect>
  );
};
