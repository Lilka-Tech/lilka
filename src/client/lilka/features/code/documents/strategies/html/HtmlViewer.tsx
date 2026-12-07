import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { PlainTextMonacoEditor } from '../../components/PlainTextMonacoEditor';
import type { DocumentViewerProps } from '../../types';
import styles from './HtmlViewer.module.css';

function modeButtonStyle(active: boolean): { background: string; color: string } {
  return {
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
  };
}

export function HtmlViewer({ ctx }: DocumentViewerProps) {
  const initialHtml = typeof ctx.data === 'string' ? ctx.data : '';
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [previewContent, setPreviewContent] = useState(initialHtml);
  const [draftContent, setDraftContent] = useState(initialHtml);
  const useAssetPreview = previewContent === initialHtml && !ctx.isDirty;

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
    <div className={styles.wrap}>
      <div className={styles.toolbar} role="toolbar" aria-label={uiText('code.document.tools.e17b14')}>
        <div className={styles.modeToggle}>
          <Button
            type="button"
            variant="ghost"
            iconOnly
            className={styles.modeButton}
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
              className={styles.modeButton}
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

      <div className={styles.previewHost}>
        {mode === 'read' ? (
          previewContent.trim() ? (
            <iframe
              title={uiText('code.preview.6e2251', { value0: ctx.descriptor.name })}
              {...(useAssetPreview ? { src: ctx.assetUrl } : { srcDoc: previewContent })}
              sandbox="allow-forms allow-popups allow-scripts"
              className={styles.previewFrame}
            />
          ) : (
            <div className={styles.empty}>{uiText('code.empty.document.click.edit.to.get.started.d98ac5')}</div>
          )
        ) : (
          <PlainTextMonacoEditor path={ctx.descriptor.path} value={draftContent} language="html" onChange={handleDraftChange} />
        )}
      </div>
    </div>
  );
}

export default HtmlViewer;
