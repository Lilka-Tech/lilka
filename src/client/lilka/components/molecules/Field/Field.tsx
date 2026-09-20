import type { ReactNode } from 'react';
import { t as uiText } from '@/client/lilka/i18n';

export interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  hintId?: string;
  right?: ReactNode;
  children?: ReactNode;
}

/**
 * Field — compact product label + optional helper/right slot above arbitrary content.
 * Mirrors mock `Field` (flow-editor.jsx:304-314).
 */
export function Field({ label, htmlFor, hint, hintId, right, children }: FieldProps) {
  const labelText = label.trim() || uiText('components.field.9c0347');
  const LabelTag = htmlFor ? 'label' : 'div';

  return (
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 6,
          minWidth: 0,
        }}
      >
        <LabelTag
          htmlFor={htmlFor}
          style={{
            minWidth: 0,
            overflowWrap: 'anywhere',
            color: 'var(--lk-fg-3)',
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.35,
          }}
        >
          {labelText}
        </LabelTag>
        {right ? <div style={{ flexShrink: 0, minHeight: 24, display: 'inline-flex', alignItems: 'center' }}>{right}</div> : null}
      </div>
      {hint ? (
        <div id={hintId} style={{ marginTop: -2, marginBottom: 6, color: 'var(--lk-fg-4)', fontSize: 11.5, lineHeight: 1.4, overflowWrap: 'anywhere' }}>
          {hint}
        </div>
      ) : null}
      {children}
    </div>
  );
}
