import { memo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { Button } from '../../atoms/Button';
import { Icon } from '../../atoms/Icon';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { ToolPayloadInspector } from './ToolPayloadInspector';
import styles from './CodeModeHtmlPreview.module.css';

export interface CodeModeHtmlPreviewProps {
  html: string;
  title?: string;
}

/**
 * Inline HTML preview rendered inside a sandboxed iframe.
 * Used by `render_html` tool output in chat messages.
 */
export const CodeModeHtmlPreview = memo(function CodeModeHtmlPreview({ html, title = 'Preview' }: CodeModeHtmlPreviewProps) {
  const [showSource, setShowSource] = useState(false);

  return (
    <Panel as="div" radius={8} className={styles.root}>
      <div className={styles.toolbar} role="toolbar" aria-label={uiText('aria.htmlPreview')}>
        <Text as="span" size={11} weight={600} tone="muted" className={styles.title}>
          <Icon name="Web" size="sm" />
          {title}
        </Text>
        <div className={styles.spacer} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setShowSource((v) => !v)}
          aria-pressed={showSource}
          className={styles.toggleButton}
        >
          <Icon name="CodeM" size="sm" />
          {showSource ? 'Preview' : uiText('components.code.c35510')}
        </Button>
      </div>
      {showSource ? (
        <ToolPayloadInspector label={uiText('components.html.code.11d6fa')} value={html} />
      ) : (
        <iframe title={title} srcDoc={html} sandbox="allow-scripts allow-forms" className={styles.iframe} aria-label={`HTML preview: ${title}`} />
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
