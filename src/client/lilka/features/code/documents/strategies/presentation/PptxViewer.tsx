import { init } from 'pptx-preview';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { MarkdownRichEditor } from '../../components/MarkdownRichEditor';
import { OfficeEditorToolbar } from '../../components/OfficeEditorToolbar';
import type { DocumentViewerProps } from '../../types';
import { useOfficeDocumentEditor } from '../../useOfficeDocumentEditor';
import styles from './PptxViewer.module.css';

type RenderStatus = 'loading' | 'ready' | 'error' | 'unsupported';

const AI_PROMPT = 'Resuma esta apresentação, slide a slide, destacando a mensagem principal.';
const STARTER_OUTLINE = '# Slide 1\n\n- Ponto principal\n\n---\n\n# Slide 2\n\n- Outro ponto\n';

export function PptxViewer({ ctx }: DocumentViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<RenderStatus>(ctx.data instanceof ArrayBuffer ? 'loading' : 'unsupported');
  const editor = useOfficeDocumentEditor(ctx, { format: 'pptx', starterMarkdown: STARTER_OUTLINE });

  const downloadUrl = `${ctx.assetUrl}&download=1`;

  useEffect(() => {
    const container = containerRef.current;
    if (editor.mode !== 'read' || !container) return;
    if (!(ctx.data instanceof ArrayBuffer)) {
      setStatus('unsupported');
      return;
    }
    const buffer = ctx.data;
    let disposed = false;
    let previewer: ReturnType<typeof init> | null = null;

    setStatus('loading');
    container.innerHTML = '';
    const innerWidth = container.clientWidth - 32;
    const width = Math.max(320, Math.floor(innerWidth) || 960);
    const height = Math.round((width * 9) / 16);

    try {
      previewer = init(container, { width, height, mode: 'list' });
      previewer
        .preview(buffer)
        .then(() => {
          if (!disposed) setStatus('ready');
        })
        .catch(() => {
          if (!disposed) setStatus('error');
        });
    } catch {
      if (!disposed) setStatus('error');
    }

    return () => {
      disposed = true;
      try {
        previewer?.destroy();
      } catch {}
      if (container) container.innerHTML = '';
    };
  }, [ctx.data, editor.mode]);

  return (
    <Stack className={styles.root}>
      <OfficeEditorToolbar
        name={ctx.descriptor.name}
        icon="Layers"
        editable={ctx.editable}
        mode={editor.mode}
        onRead={() => editor.setMode('read')}
        onEdit={() => void editor.enterEdit()}
        canSave={ctx.isDirty && editor.markdown !== null}
        onSave={() => void editor.save()}
        onAskAi={() => ctx.ai.compose(AI_PROMPT, { attachmentPath: ctx.descriptor.path })}
        downloadUrl={downloadUrl}
      />

      {editor.mode === 'read' ? (
        <div className={styles.previewWrap}>
          <div ref={containerRef} className={styles.previewContainer} />
          {status === 'loading' && (
            <div className={styles.overlay} role="status">
              <Icon name="Refresh" size="lg" className={styles.iconMuted} />
              <Text as="span" size={13} tone="secondary">
                {uiText('components.rendering.slides.981374')}
              </Text>
            </div>
          )}
          {(status === 'error' || status === 'unsupported') && (
            <div className={styles.overlay} role="status">
              <Icon name="Layers" size="lg" className={styles.iconMuted} />
              <Text as="span" size={13} tone="secondary" className={styles.errorText}>
                {uiText('code.could.not.preview.this.presentation.you.can.edit.or.271211')}
              </Text>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.editorScroll}>
          {editor.loadingMarkdown ? (
            <div className={styles.notice}>{uiText('code.preparing.presentation.for.editing.ab599a')}</div>
          ) : (
            <Stack gap={12} className={styles.editorStack}>
              {editor.importWarning && <div className={`${styles.notice} ${styles.importWarning}`}>{editor.importWarning}</div>}
              <div className={styles.notice}>{uiText('code.use.level.1.headings.and.horizontal.rules.to.separate.53bb67')}</div>
              {editor.markdown !== null && (
                <div className={styles.page}>
                  <MarkdownRichEditor
                    initialMarkdown={editor.markdown}
                    placeholder={uiText('components.write.the.slide.outline.645f58')}
                    onChange={editor.onDraftChange}
                  />
                </div>
              )}
            </Stack>
          )}
        </div>
      )}
    </Stack>
  );
}

export default PptxViewer;
