import { type CSSProperties, memo, useState } from 'react';
import { Icon } from '../../atoms/Icon';

export interface CodeModeHtmlPreviewProps {
  html: string;
  title?: string;
}

const rootStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  overflow: 'hidden',
  background: 'var(--lk-panel)',
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
  minHeight: 32,
};

const titleStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  display: 'flex',
  alignItems: 'center',
  gap: 5,
};

const iframeStyle: CSSProperties = {
  width: '100%',
  height: 400,
  border: 0,
  background: '#fff',
  display: 'block',
};

const sourceStyle: CSSProperties = {
  margin: 0,
  padding: 10,
  maxHeight: 300,
  overflowY: 'auto',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  wordBreak: 'break-word',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg-2)',
  background: 'var(--lk-bg-2)',
};

/**
 * Inline HTML preview rendered inside a sandboxed iframe.
 * Used by `render_html` tool output in chat messages.
 */
export const CodeModeHtmlPreview = memo(function CodeModeHtmlPreview({ html, title = 'Preview' }: CodeModeHtmlPreviewProps) {
  const [showSource, setShowSource] = useState(false);

  return (
    <div style={rootStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label="HTML Preview">
        <span style={titleStyle}>
          <Icon name="Web" size="sm" />
          {title}
        </span>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm"
          onClick={() => setShowSource((v) => !v)}
          aria-pressed={showSource}
          style={{ fontSize: 10, minHeight: 24, padding: '2px 6px' }}
        >
          <Icon name="CodeM" size="sm" />
          {showSource ? 'Preview' : 'Código'}
        </button>
      </div>
      {showSource ? (
        <pre style={sourceStyle} dir="auto">
          {html}
        </pre>
      ) : (
        <iframe title={title} srcDoc={html} sandbox="allow-scripts allow-forms" style={iframeStyle} aria-label={`HTML preview: ${title}`} />
      )}
    </div>
  );
});

/**
 * Attempts to parse a tool output string as a `__lilka_render: 'html'` marker.
 * Returns the parsed data or null if the output is not an HTML render marker.
 */
export function parseHtmlRenderMarker(output: string | undefined): { html: string; title?: string } | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    if (parsed && typeof parsed === 'object' && parsed.__lilka_render === 'html' && typeof parsed.html === 'string') {
      return { html: parsed.html, title: parsed.title };
    }
  } catch {
    // Not JSON or not a render marker
  }
  return null;
}
