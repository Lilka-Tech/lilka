import { useMemo } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { formatProtectedToolPayload } from '@/shared/helpers/presentation-redaction.helper';
import styles from './ToolPayloadInspector.module.css';

// Cap the rendered payload so a huge tool result cannot bloat the message; the
// full value is still available server-side and via the conversation history.
const MAX_RENDERED_CHARS = 8000;

/**
 * Minimal tool payload block: a small direction icon (input/output) and the JSON
 * value. Intentionally lean — no search, copy, download, or text label — so a
 * tool call reads compactly. `label` is kept for the accessible name only.
 */
export function ToolPayloadInspector({
  label,
  value,
  icon,
  floatingLabel = false,
}: {
  label: string;
  value: string;
  icon?: IconName;
  floatingLabel?: boolean;
}) {
  const text = useMemo(() => formatProtectedToolPayload(value), [value]);
  const truncated = text.length > MAX_RENDERED_CHARS;
  const preview = truncated ? text.slice(0, MAX_RENDERED_CHARS) : text;

  if (floatingLabel) {
    return (
      <div className={styles.floatingWrap}>
        <Text
          as="span"
          data-message-selection-chrome
          aria-hidden="true"
          size={10}
          weight={500}
          tone="muted"
          className={styles.floatingLabel}
        >
          {label}
        </Text>
        <pre
          dir="auto"
          className={styles.preFloating}
        >
          {preview || uiText('components.no.data.fdd3dc')}
          {truncated ? '\n…' : ''}
        </pre>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <Text as="div" tone="muted" className={styles.labelRow}>
        {icon ? (
          <Icon name={icon} size="sm" aria-label={label} className={styles.labelIcon} />
        ) : (
          <span className={styles.labelText}>{label}</span>
        )}
      </Text>
      <pre
        dir="auto"
        className={styles.pre}
      >
        {preview || uiText('components.no.data.fdd3dc')}
        {truncated ? '\n…' : ''}
      </pre>
    </div>
  );
}
