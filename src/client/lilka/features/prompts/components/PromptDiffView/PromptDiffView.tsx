import * as monaco from 'monaco-editor';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { LILKA_MONACO_THEME_ID } from '@/client/lilka/features/appearance/workbenchTheme';

interface PromptDiffViewProps {
  originalContent: string;
  modifiedContent: string;
}

export function PromptDiffView({ originalContent, modifiedContent }: PromptDiffViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const diffEditorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const { effectiveTheme } = useTheme();

  useEffect(() => {
    if (!containerRef.current) return;

    const diffEditor = monaco.editor.createDiffEditor(containerRef.current, {
      theme: LILKA_MONACO_THEME_ID,
      readOnly: true,
      automaticLayout: true,
      renderSideBySide: true,
      minimap: { enabled: false },
    });

    diffEditorRef.current = diffEditor;

    const originalModel = monaco.editor.createModel(originalContent, 'markdown');
    const modifiedModel = monaco.editor.createModel(modifiedContent, 'markdown');

    diffEditor.setModel({
      original: originalModel,
      modified: modifiedModel,
    });

    return () => {
      diffEditor.dispose();
      originalModel.dispose();
      modifiedModel.dispose();
    };
  }, []);

  useEffect(() => {
    if (diffEditorRef.current) {
      const models = diffEditorRef.current.getModel();
      if (models) {
        if (models.original.getValue() !== originalContent) {
          models.original.setValue(originalContent);
        }
        if (models.modified.getValue() !== modifiedContent) {
          models.modified.setValue(modifiedContent);
        }
      }
    }
  }, [originalContent, modifiedContent]);

  return (
    <div style={{ flex: 1, overflow: 'hidden', minHeight: '300px', width: '100%', display: 'flex' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
