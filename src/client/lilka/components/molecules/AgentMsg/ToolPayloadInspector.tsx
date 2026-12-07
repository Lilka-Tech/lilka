import { useMemo } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { formatProtectedToolPayload } from '@/shared/helpers/presentation-redaction.helper';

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
      <div style={{ position: 'relative', minWidth: 0 }}>
        <Text
          as="span"
          data-message-selection-chrome
          aria-hidden="true"
          size={10}
          weight={500}
          tone="muted"
          style={{
            position: 'absolute',
            top: 6,
            right: 8,
            letterSpacing: '0.02em',
            opacity: 0.45,
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          {label}
        </Text>
        <pre
          dir="auto"
          style={{
            margin: 0,
            padding: '20px 8px 6px',
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-bg-2)',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            maxHeight: 200,
            overflowY: 'auto',
            color: 'var(--lk-fg-2)',
            fontSize: 11,
            userSelect: 'text',
            cursor: 'text',
          }}
        >
          {preview || uiText('components.no.data.fdd3dc')}
          {truncated ? '\n…' : ''}
        </pre>
      </div>
    );
  }

  return (
    <div style={{ minWidth: 0 }}>
      <Text as="div" tone="muted" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
        {icon ? (
          <Icon name={icon} size="sm" aria-label={label} style={{ width: 13, height: 13, opacity: 0.7 }} />
        ) : (
          <span style={{ fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</span>
        )}
      </Text>
      <pre
        dir="auto"
        style={{
          margin: 0,
          padding: '6px 8px',
          border: '1px solid var(--lk-border)',
          borderRadius: 6,
          background: 'var(--lk-bg-2)',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
          maxHeight: 200,
          overflowY: 'auto',
          color: 'var(--lk-fg-2)',
          fontSize: 11,
          userSelect: 'text',
          cursor: 'text',
        }}
      >
        {preview || uiText('components.no.data.fdd3dc')}
        {truncated ? '\n…' : ''}
      </pre>
    </div>
  );
}
