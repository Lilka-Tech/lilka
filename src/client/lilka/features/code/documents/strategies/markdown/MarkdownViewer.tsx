import { EditorContent, useEditor } from '@tiptap/react';
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { buildMarkdownComponents } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { buildMarkdownEditorExtensions, MARKDOWN_EDITOR_CSS } from '../../components/MarkdownRichEditor';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';

const wrapStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' };

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
  flexWrap: 'wrap',
};

const scrollStyle: CSSProperties = { flex: 1, minHeight: 0, overflow: 'auto', background: 'var(--lk-bg)' };

const pageStyle: CSSProperties = {
  maxWidth: 820,
  margin: '0 auto',
  padding: '28px 32px 96px',
  minWidth: 0,
  color: 'var(--lk-fg)',
  fontSize: 14,
  lineHeight: 1.7,
};

function toolbarButton(active: boolean): CSSProperties {
  return {
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
  };
}

export function MarkdownViewer({ ctx }: DocumentViewerProps) {
  const initialMarkdown = typeof ctx.data === 'string' ? ctx.data : '';
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [previewContent, setPreviewContent] = useState(initialMarkdown);
  const mdComponents = useMemo(() => buildMarkdownComponents(false), []);
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions: buildMarkdownEditorExtensions('Escreva em Markdown, estilo Notion…'),
      content: initialMarkdown,
      contentType: 'markdown',
      onUpdate: () => {
        ctx.markDirty(true);
      },
    },
    [],
  );

  const syncPreview = useCallback(() => {
    if (editor) {
      setPreviewContent(editor.getMarkdown());
    }
  }, [editor]);

  const handleSave = useCallback(async () => {
    if (!editor) return;
    try {
      await ctx.save(editor.getMarkdown());
    } catch {
      window.alert('Não foi possível salvar o arquivo.');
    }
  }, [ctx, editor]);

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
    syncPreview();
    setMode('read');
  }, [syncPreview]);

  return (
    <div style={wrapStyle}>
      <style>{MARKDOWN_EDITOR_CSS}</style>
      <div style={toolbarStyle} role="toolbar" aria-label="Ferramentas do documento">
        <div style={{ display: 'inline-flex', border: '1px solid var(--lk-border)', borderRadius: 6, overflow: 'hidden' }}>
          <button
            type="button"
            className="lk-btn lk-ghost lk-sm"
            style={{ borderRadius: 0, ...toolbarButton(mode === 'read') }}
            onClick={enterRead}
            aria-pressed={mode === 'read'}
          >
            <Icon name="Eye" size="sm" /> Ler
          </button>
          {ctx.editable && (
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm"
              style={{ borderRadius: 0, ...toolbarButton(mode === 'edit') }}
              onClick={() => setMode('edit')}
              aria-pressed={mode === 'edit'}
            >
              <Icon name="Pencil" size="sm" /> Editar
            </button>
          )}
        </div>

        {mode === 'edit' && editor && (
          <div style={{ display: 'inline-flex', gap: 2 }}>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm lk-icon"
              title="Negrito"
              style={toolbarButton(editor.isActive('bold'))}
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              <span style={{ fontWeight: 700 }}>B</span>
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm lk-icon"
              title="Itálico"
              style={toolbarButton(editor.isActive('italic'))}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            >
              <span style={{ fontStyle: 'italic' }}>I</span>
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm lk-icon"
              title="Título"
              style={toolbarButton(editor.isActive('heading', { level: 2 }))}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            >
              H2
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm lk-icon"
              title="Lista"
              style={toolbarButton(editor.isActive('bulletList'))}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
            >
              <Icon name="List" size="sm" />
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm lk-icon"
              title="Tarefas"
              style={toolbarButton(editor.isActive('taskList'))}
              onClick={() => editor.chain().focus().toggleTaskList().run()}
            >
              <Icon name="Check" size="sm" />
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm lk-icon"
              title="Tabela"
              onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            >
              <Icon name="Grid" size="sm" />
            </button>
          </div>
        )}

        <div style={{ flex: 1 }} />
        {mode === 'edit' && (
          <button type="button" className="lk-btn lk-sm" disabled={!ctx.isDirty} onClick={() => void handleSave()}>
            <Icon name="Check" size="sm" /> Salvar
          </button>
        )}
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm"
          onClick={() => ctx.ai.compose('Resuma este documento markdown e sugira melhorias de estrutura e clareza.', { attachmentPath: ctx.descriptor.path })}
        >
          <Icon name="Sparkles" size="sm" /> Perguntar à IA
        </button>
        <a className="lk-btn lk-ghost lk-sm" href={downloadUrl} download={ctx.descriptor.name}>
          <Icon name="Download" size="sm" /> Baixar
        </a>
      </div>

      <div style={scrollStyle}>
        {mode === 'read' ? (
          <div style={pageStyle} dir="auto">
            {previewContent.trim() ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                {previewContent}
              </ReactMarkdown>
            ) : (
              <span style={{ color: 'var(--lk-fg-3)' }}>Documento vazio. Clique em Editar para começar.</span>
            )}
          </div>
        ) : (
          <div className="lk-md-editor" style={pageStyle}>
            <EditorContent editor={editor} />
          </div>
        )}
      </div>
    </div>
  );
}

export default MarkdownViewer;
