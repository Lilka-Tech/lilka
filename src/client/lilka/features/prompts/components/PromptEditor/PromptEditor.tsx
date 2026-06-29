import { useEffect } from 'react';
import { useMonacoEditor } from '@/client/lilka/features/code/hooks/useMonacoEditor';

interface PromptEditorProps {
  content: string;
  onChange: (content: string) => void;
  readOnly?: boolean;
}

export function PromptEditor({ content, onChange, readOnly }: PromptEditorProps) {
  const { containerRef, editorRef, isReady, openFile, replaceFileContent } = useMonacoEditor({
    onContentChange: (path, newContent) => {
      onChange(newContent);
    },
  });

  // Initialize file
  useEffect(() => {
    if (isReady) {
      openFile('prompt.md', content, 'markdown');
    }
  }, [isReady]);

  // Update file when props change from outside
  useEffect(() => {
    if (isReady) {
      replaceFileContent('prompt.md', content, 'markdown');
    }
  }, [content, isReady, replaceFileContent]);

  useEffect(() => {
    if (isReady && editorRef.current) {
      editorRef.current.updateOptions({ readOnly });
    }
  }, [isReady, readOnly]);

  return (
    <div style={{ flex: 1, overflow: 'hidden', minHeight: '300px', width: '100%', display: 'flex' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
