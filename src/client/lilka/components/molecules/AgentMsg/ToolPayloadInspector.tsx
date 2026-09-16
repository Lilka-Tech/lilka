import { useMemo } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { formatProtectedToolPayload } from '@/shared/helpers/presentation-redaction.helper';

// Cap the rendered payload so a huge tool result cannot bloat the message; the
// full value is still available server-side and via the conversation history.
const MAX_RENDERED_CHARS = 8000;

/**
 * Minimal tool payload block: a small label (Input/Output) and the JSON value.
 * Intentionally lean — no search, copy, or download controls — so a tool call
 * reads as a compact "called <tool>" with its input/output, not a full inspector.
 */
export function ToolPayloadInspector({ label, value }: { label: string; value: string }) {
  const text = useMemo(() => formatProtectedToolPayload(value), [value]);
  const truncated = text.length > MAX_RENDERED_CHARS;
  const preview = truncated ? text.slice(0, MAX_RENDERED_CHARS) : text;

  return (
    <div role="group" style={{ minWidth: 0 }} aria-label={uiText('components.tool.fcfe70', { value0: label })}>
      <div
        style={{ color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff)', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 3 }}
      >
        {label}
      </div>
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
        }}
      >
        {preview || uiText('components.no.data.fdd3dc')}
        {truncated ? '\n…' : ''}
      </pre>
    </div>
  );
}
