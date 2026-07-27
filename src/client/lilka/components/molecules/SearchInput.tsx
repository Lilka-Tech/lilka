import type { CSSProperties } from 'react';
import { Icon } from '../atoms/Icon';
import { inputStyle } from './inputStyle';

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  /** Optional additional styles for the input element. */
  inputStyle?: CSSProperties;
  /** Optional additional styles for the wrapper. */
  wrapperStyle?: CSSProperties;
  /** Icon horizontal offset — default is 10px. */
  iconLeft?: number;
  /** Input padding-left — default is 28px. */
  inputPaddingLeft?: number;
  /** Optional additional props passed to the input element. */
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
}

/**
 * SearchInput — reusable search input with a left-aligned search icon.
 *
 * Encapsulates the common pattern used across sidebars and pages:
 * a relative wrapper, an absolutely positioned Icon name="Search",
 * and an input with paddingLeft to avoid icon overlap.
 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  inputStyle: extraInputStyle,
  wrapperStyle,
  iconLeft = 10,
  inputPaddingLeft = 28,
  inputProps,
}: SearchInputProps) {
  return (
    <div style={{ position: 'relative', ...wrapperStyle }}>
      <Icon
        name="Search"
        size="sm"
        style={{ position: 'absolute', left: iconLeft, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }}
      />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        style={{ ...inputStyle, paddingLeft: inputPaddingLeft, ...extraInputStyle }}
        {...inputProps}
      />
    </div>
  );
}
