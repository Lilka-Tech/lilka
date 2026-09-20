import { useCallback, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import { base64ToUint8 } from './binary';
import type { DocumentViewerContext } from './types';

export type OfficeEditorMode = 'read' | 'edit';

interface UseOfficeDocumentEditorOptions {
  format: 'docx' | 'pptx';
  /** When provided, a failed import falls back to this template instead of erroring. */
  starterMarkdown?: string;
}

/**
 * Shared edit-mode logic for Word/PowerPoint viewers: converts the document to
 * markdown (via the office router), tracks the draft, saves it back through
 * pandoc, and wires the Cmd/Ctrl+S shortcut. Keeps WordViewer/PptxViewer thin.
 */
export function useOfficeDocumentEditor(ctx: DocumentViewerContext, options: UseOfficeDocumentEditorOptions) {
  const [mode, setMode] = useState<OfficeEditorMode>('read');
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [markdownError, setMarkdownError] = useState<string | null>(null);
  const [importWarning, setImportWarning] = useState<string | null>(null);
  const [loadingMarkdown, setLoadingMarkdown] = useState(false);
  const draftRef = useRef('');

  const enterEdit = useCallback(async () => {
    setMode('edit');
    if (markdown !== null || loadingMarkdown) return;
    setLoadingMarkdown(true);
    setMarkdownError(null);
    setImportWarning(null);
    try {
      const result = await trpcClient.officeRouter.documentToMarkdown.query({ path: ctx.descriptor.path, projectRoot: ctx.projectRoot });
      const content = result.markdown.trim() || options.starterMarkdown || '';
      setMarkdown(content);
      draftRef.current = content;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'erro';
      if (options.starterMarkdown !== undefined) {
        setImportWarning(uiText('code.could.not.import.the.current.content.you.can.7920c7', { value0: message }));
        setMarkdown(options.starterMarkdown);
        draftRef.current = options.starterMarkdown;
      } else {
        setMarkdownError(message === 'erro' ? uiText('code.could.not.prepare.the.document.for.editing.ebf75e') : message);
      }
    } finally {
      setLoadingMarkdown(false);
    }
  }, [ctx.descriptor.path, ctx.projectRoot, loadingMarkdown, markdown, options.starterMarkdown]);

  const onDraftChange = useCallback(
    (value: string) => {
      draftRef.current = value;
      ctx.markDirty(true);
    },
    [ctx],
  );

  const save = useCallback(async () => {
    try {
      const { base64 } = await trpcClient.officeRouter.markdownToDocument.mutate({ markdown: draftRef.current, format: options.format });
      await ctx.saveBinary(base64ToUint8(base64));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : uiText('code.could.not.save.the.file.96021d'));
    }
  }, [ctx, options.format]);

  useEffect(() => {
    if (mode !== 'edit') return;
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [mode, save]);

  return { mode, setMode, enterEdit, markdown, markdownError, importWarning, loadingMarkdown, onDraftChange, save };
}
