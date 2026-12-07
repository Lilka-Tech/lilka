import type { ReactNode } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';
import styles from './Field.module.css';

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
    <div className={styles.root}>
      <Inline
        gap={8}
        align="start"
        justify="between"
        className={styles.header}
      >
        <LabelTag
          htmlFor={htmlFor}
          className={styles.label}
        >
          {labelText}
        </LabelTag>
        {right ? <div className={styles.right}>{right}</div> : null}
      </Inline>
      {hint ? (
        <div id={hintId} className={styles.hint}>
          {hint}
        </div>
      ) : null}
      {children}
    </div>
  );
}
