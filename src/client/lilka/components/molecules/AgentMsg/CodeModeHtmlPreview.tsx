import { type CSSProperties, memo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { Button } from '../../atoms/Button';
import { Icon } from '../../atoms/Icon';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { ToolPayloadInspector } from './ToolPayloadInspector';

export interface CodeModeHtmlPreviewProps {
  html: string;
  title?: string;
}

const rootStyle: CSSProperties = {
  overflow: 'hidden',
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

/**
 * Inline HTML preview rendered inside a sandboxed iframe.
 * Used by `render_html` tool output in chat messages.
 */
export const CodeModeHtmlPreview = memo(function CodeModeHtmlPreview({ html, title = 'Preview' }: CodeModeHtmlPreviewProps) {
  const [showSource, setShowSource] = useState(false);

  return (
    <Panel as="div" radius={8} style={rootStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label="HTML Preview">
        <Text as="span" size={11} weight={600} tone="muted" style={titleStyle}>
          <Icon name="Web" size="sm" />
          {title}
        </Text>
        <div style={{ flex: 1 }} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setShowSource((v) => !v)}
          aria-pressed={showSource}
          style={{ fontSize: 10, minHeight: 24, padding: '2px 6px' }}
        >
          <Icon name="CodeM" size="sm" />
          {showSource ? 'Preview' : uiText('components.code.c35510')}
        </Button>
      </div>
      {showSource ? (
        <ToolPayloadInspector label={uiText('components.html.code.11d6fa')} value={html} />
      ) : (
        <iframe title={title} srcDoc={html} sandbox="allow-scripts allow-forms" style={iframeStyle} aria-label={`HTML preview: ${title}`} />
      )}
    </Panel>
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
