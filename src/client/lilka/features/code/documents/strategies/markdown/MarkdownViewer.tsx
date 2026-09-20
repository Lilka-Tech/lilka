import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { buildMarkdownComponents } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { t as uiText } from '@/client/lilka/i18n';
import { PlainTextMonacoEditor } from '../../components/PlainTextMonacoEditor';
import type { DocumentViewerProps } from '../../types';

const wrapStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' };

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '2px 6px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
  flexWrap: 'wrap',
};

const scrollStyle: CSSProperties = { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', background: 'var(--lk-bg)' };

const pageStyle: CSSProperties = {
  maxWidth: 820,
  margin: '0 auto',
  padding: '28px 32px 96px',
  minWidth: 0,
  color: 'var(--lk-fg)',
  fontSize: 14,
  lineHeight: 1.7,
};

const modeToggleStyle: CSSProperties = {
  display: 'inline-flex',
  border: '1px solid var(--lk-border)',
  borderRadius: 3,
  overflow: 'hidden',
  flexShrink: 0,
};

function modeButtonStyle(active: boolean): CSSProperties {
  return {
    width: 22,
    height: 20,
    minWidth: 22,
    minHeight: 20,
    padding: 0,
    border: 'none',
    boxShadow: 'none',
    borderRadius: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
  };
}

export function MarkdownViewer({ ctx }: DocumentViewerProps) {
  const initialMarkdown = typeof ctx.data === 'string' ? ctx.data : '';
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [previewContent, setPreviewContent] = useState(initialMarkdown);
  const [draftContent, setDraftContent] = useState(initialMarkdown);
  const mdComponents = useMemo(() => buildMarkdownComponents(false), []);

  const handleDraftChange = useCallback(
    (next: string) => {
      setDraftContent(next);
      ctx.markDirty(true);
    },
    [ctx],
  );

  const handleSave = useCallback(async () => {
    try {
      await ctx.save(draftContent);
      setPreviewContent(draftContent);
    } catch {
      window.alert(uiText('code.could.not.save.the.file.96021d'));
    }
  }, [ctx, draftContent]);

  useEffect(() => {
    if (mode !== 'edit') return;
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [handleSave, mode]);

  const enterRead = useCallback(() => {
    setPreviewContent(draftContent);
    setMode('read');
  }, [draftContent]);

  return (
    <div style={wrapStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label={uiText('code.document.tools.e17b14')}>
        <div style={modeToggleStyle}>
          <Button
            type="button"
            variant="ghost"
            iconOnly
            style={modeButtonStyle(mode === 'read')}
            onClick={enterRead}
            aria-pressed={mode === 'read'}
            aria-label={uiText('components.read.a8af6d')}
            title={uiText('components.read.a8af6d')}
          >
            <Icon name="Eye" size="sm" />
          </Button>
          {ctx.editable && (
            <Button
              type="button"
              variant="ghost"
              iconOnly
              style={modeButtonStyle(mode === 'edit')}
              onClick={() => setMode('edit')}
              aria-pressed={mode === 'edit'}
              aria-label={uiText('chat.edit.2b5f23')}
              title={uiText('chat.edit.2b5f23')}
            >
              <Icon name="Pencil" size="sm" />
            </Button>
          )}
        </div>
      </div>

      <div style={scrollStyle}>
        {mode === 'read' ? (
          <div style={pageStyle} dir="auto">
            {previewContent.trim() ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                {previewContent}
              </ReactMarkdown>
            ) : (
              <span style={{ color: 'var(--lk-fg-3)' }}>{uiText('code.empty.document.click.edit.to.get.started.d98ac5')}</span>
            )}
          </div>
        ) : (
          <PlainTextMonacoEditor path={ctx.descriptor.path} value={draftContent} language="markdown" onChange={handleDraftChange} />
        )}
      </div>
    </div>
  );
}

export default MarkdownViewer;
