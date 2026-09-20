import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { type CSSProperties, useEffect } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import './MarkdownRichEditor.css';

/** Shared Tiptap extension set for the Notion-style markdown editing surfaces. */
export function buildMarkdownEditorExtensions(placeholder?: string) {
  return [
    StarterKit,
    Markdown,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Image,
    Placeholder.configure({ placeholder: placeholder ?? uiText('components.write.210cd1') }),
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
      <EditorContent editor={editor} />
    </div>
  );
}
