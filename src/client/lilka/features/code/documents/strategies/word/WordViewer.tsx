import { renderAsync } from 'docx-preview';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { MarkdownRichEditor } from '../../components/MarkdownRichEditor';
import { OfficeEditorToolbar } from '../../components/OfficeEditorToolbar';
import type { DocumentViewerProps } from '../../types';
import { useOfficeDocumentEditor } from '../../useOfficeDocumentEditor';

type RenderStatus = 'loading' | 'ready' | 'error';

const rootStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--lk-bg)', color: 'var(--lk-fg)' };
const scrollAreaStyle: CSSProperties = { position: 'relative', flex: 1, minHeight: 0, overflow: 'auto', padding: '24px 16px', background: 'var(--lk-bg)' };
const pageStyle: CSSProperties = {
  maxWidth: 820,
  margin: '0 auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  padding: '48px 56px',
  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.08)',
  color: 'var(--lk-fg)',
};
const noticeStyle: CSSProperties = {
  maxWidth: 640,
  margin: '0 auto',
  padding: '16px 20px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  fontSize: 13,
  lineHeight: 1.5,
};

export function WordViewer({ ctx }: DocumentViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<RenderStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const editor = useOfficeDocumentEditor(ctx, { format: 'docx' });

  const isArrayBuffer = ctx.data instanceof ArrayBuffer;
  const downloadUrl = `${ctx.assetUrl}&download=1`;

  useEffect(() => {
    const container = containerRef.current;
    if (editor.mode !== 'read' || !container || !(ctx.data instanceof ArrayBuffer)) return;

    let cancelled = false;
    setStatus('loading');
    setErrorMessage(null);
    container.innerHTML = '';

    renderAsync(ctx.data, container, undefined, { inWrapper: true, ignoreWidth: false, ignoreHeight: true, className: 'lk-docx' })
      .then(() => {
        if (!cancelled) setStatus('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        container.innerHTML = '';
        const detail = error instanceof Error ? error.message : String(error);
        setErrorMessage(
          ctx.descriptor.extension === '.doc'
            ? uiText('code.legacy.binary.doc.files.cannot.be.displayed.convert.the.118d82')
            : uiText('code.could.not.render.984381', { value0: detail }).trim(),
        );
        setStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [ctx.data, ctx.descriptor.extension, editor.mode]);

  return (
    <div style={rootStyle}>
      <OfficeEditorToolbar
        name={ctx.descriptor.name}
        icon="File"
        editable={ctx.editable}
        mode={editor.mode}
        onRead={() => editor.setMode('read')}
        onEdit={() => void editor.enterEdit()}
        canSave={ctx.isDirty && editor.markdown !== null}
        onSave={() => void editor.save()}
        onAskAi={() => ctx.ai.compose('Resuma este documento do Word e liste os pontos principais.', { attachmentPath: ctx.descriptor.path })}
        downloadUrl={downloadUrl}
      />

      <div style={scrollAreaStyle}>
        {editor.mode === 'read' ? (
          isArrayBuffer ? (
            <>
              <div ref={containerRef} style={{ ...pageStyle, display: status === 'error' ? 'none' : 'block' }} />
              {status === 'error' && <div style={{ ...noticeStyle, color: 'var(--lk-err)' }}>{errorMessage}</div>}
            </>
          ) : (
            <div style={noticeStyle}>{uiText('code.no.content.to.preview.use.download.b93a48')}</div>
          )
        ) : editor.loadingMarkdown ? (
          <div style={noticeStyle}>{uiText('code.preparing.document.for.editing.f18256')}</div>
        ) : editor.markdownError ? (
          <div style={{ ...noticeStyle, color: 'var(--lk-err)' }}>{editor.markdownError}</div>
        ) : editor.markdown !== null ? (
          <div style={pageStyle}>
            <MarkdownRichEditor initialMarkdown={editor.markdown} placeholder={uiText('components.edit.the.document.15ab2d')} onChange={editor.onDraftChange} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default WordViewer;
