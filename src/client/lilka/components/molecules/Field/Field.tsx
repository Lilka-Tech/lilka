import type { ReactNode } from 'react';

export interface FieldProps {
  label: string;
  right?: ReactNode;
  children?: ReactNode;
}

/**
 * Field — uppercase label + optional right slot above arbitrary content.
 * Mirrors mock `Field` (flow-editor.jsx:304-314).
 */
export function Field({ label, right, children }: FieldProps) {
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 4,
        }}
      >
        <div
          style={{
            fontSize: 10.5,
            textTransform: 'uppercase',
            letterSpacing: 0.6,
            color: 'var(--lk-fg-4)',
            fontWeight: 600,
          }}
        >
          {label}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}
