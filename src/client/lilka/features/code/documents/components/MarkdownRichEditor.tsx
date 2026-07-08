import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { type CSSProperties, useEffect } from 'react';

export const MARKDOWN_EDITOR_CSS = `
.lk-md-editor .ProseMirror { outline: none; min-height: 320px; color: var(--lk-fg); }
.lk-md-editor .ProseMirror > * + * { margin-top: 0.75em; }
.lk-md-editor .ProseMirror h1 { font-size: 1.9em; font-weight: 700; line-height: 1.25; }
.lk-md-editor .ProseMirror h2 { font-size: 1.5em; font-weight: 700; line-height: 1.3; }
.lk-md-editor .ProseMirror h3 { font-size: 1.25em; font-weight: 650; }
.lk-md-editor .ProseMirror ul, .lk-md-editor .ProseMirror ol { padding-left: 1.4em; }
.lk-md-editor .ProseMirror ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
.lk-md-editor .ProseMirror ul[data-type="taskList"] li { display: flex; gap: 0.5em; align-items: flex-start; }
.lk-md-editor .ProseMirror code { background: var(--lk-bg-3); border-radius: 4px; padding: 0.1em 0.35em; font-family: var(--lk-ff-mono); font-size: 0.9em; }
.lk-md-editor .ProseMirror pre { background: var(--lk-bg-2); border: 1px solid var(--lk-border); border-radius: 8px; padding: 12px; overflow: auto; font-family: var(--lk-ff-mono); font-size: 0.85em; }
.lk-md-editor .ProseMirror pre code { background: none; padding: 0; }
.lk-md-editor .ProseMirror blockquote { border-left: 3px solid var(--lk-border-strong); padding-left: 12px; color: var(--lk-fg-2); }
.lk-md-editor .ProseMirror a { color: var(--lk-accent); text-decoration: underline; }
.lk-md-editor .ProseMirror hr { border: none; border-top: 1px solid var(--lk-border); }
.lk-md-editor .ProseMirror img { max-width: 100%; border-radius: 8px; }
.lk-md-editor .ProseMirror table { border-collapse: collapse; width: 100%; }
.lk-md-editor .ProseMirror th, .lk-md-editor .ProseMirror td { border: 1px solid var(--lk-border); padding: 6px 10px; text-align: left; }
.lk-md-editor .ProseMirror th { background: var(--lk-bg-2); font-weight: 650; }
.lk-md-editor .ProseMirror p.is-editor-empty:first-child::before { content: attr(data-placeholder); color: var(--lk-fg-4); float: left; height: 0; pointer-events: none; }
`;

/** Shared Tiptap extension set for the Notion-style markdown editing surfaces. */
export function buildMarkdownEditorExtensions(placeholder?: string) {
  return [
    StarterKit,
    Markdown,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Image,
    Placeholder.configure({ placeholder: placeholder ?? 'Escreva…' }),
  ];
}

interface MarkdownRichEditorProps {
  initialMarkdown: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  style?: CSSProperties;
}

/**
 * Reusable Notion-style Tiptap editor whose source of truth is markdown.
 * Shared by the Markdown, Word and PowerPoint editing surfaces.
 */
export function MarkdownRichEditor({ initialMarkdown, onChange, placeholder, style }: MarkdownRichEditorProps) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions: buildMarkdownEditorExtensions(placeholder),
      content: initialMarkdown,
      contentType: 'markdown',
      onUpdate: ({ editor: instance }) => {
        onChange(instance.getMarkdown());
      },
    },
    [],
  );

  useEffect(() => {
    return () => {
      editor?.destroy();
    };
  }, [editor]);

  return (
    <div className="lk-md-editor" style={style}>
      <style>{MARKDOWN_EDITOR_CSS}</style>
      <EditorContent editor={editor} />
    </div>
  );
}
