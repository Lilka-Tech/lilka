import * as monaco from 'monaco-editor';
import { type CSSProperties, useEffect, useRef } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { LILKA_MONACO_THEME_ID } from '@/client/lilka/features/appearance/workbenchTheme';
import { defineLilkaMonacoTheme } from '@/client/lilka/features/code/hooks/useMonacoEditor';
import { attachMonacoSelectionComment } from '@/client/lilka/features/code/utils/attachMonacoSelectionComment';

const containerStyle: CSSProperties = { flex: 1, minHeight: 0, width: '100%' };

interface PlainTextMonacoEditorProps {
  path: string;
  value: string;
  language?: string;
  onChange?: (value: string) => void;
}

/** Standalone Monaco surface for document viewers that need plain-text editing. */
export function PlainTextMonacoEditor({ path, value, language = 'markdown', onChange }: PlainTextMonacoEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const suppressChangeRef = useRef(false);
  const pendingLocalValuesRef = useRef<string[]>([]);
  const onChangeRef = useRef(onChange);
  const { effectiveTheme } = useTheme();
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  const themeRef = useRef(effectiveTheme);
  valueRef.current = value;
  themeRef.current = effectiveTheme;

  useEffect(() => {
    if (!containerRef.current) return;
    defineLilkaMonacoTheme(themeRef.current);

    const editor = monaco.editor.create(containerRef.current, {
      theme: LILKA_MONACO_THEME_ID,
      automaticLayout: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      minimap: { enabled: false },
      fixedOverflowWidgets: true,
      scrollBeyondLastLine: false,
      renderWhitespace: 'selection',
      tabSize: 2,
      lineNumbers: 'on',
      wordWrap: 'off',
      cursorBlinking: 'smooth',
      smoothScrolling: true,
      padding: { top: 16, bottom: 16 },
    });

    const model = monaco.editor.createModel(valueRef.current, language, monaco.Uri.file(path));
    pendingLocalValuesRef.current = [];
    editor.setModel(model);

    const changeDisposable = model.onDidChangeContent(() => {
      if (suppressChangeRef.current) return;
      const next = model.getValue();
      if (onChangeRef.current) pendingLocalValuesRef.current.push(next);
      onChangeRef.current?.(next);
    });

    const selectionCommentBridge = attachMonacoSelectionComment(editor, () => ({
      id: `plain-monaco:${path}`,
      sourceLabel: path,
    }));

    editorRef.current = editor;

    return () => {
      selectionCommentBridge.dispose();
      changeDisposable.dispose();
      editor.dispose();
      model.dispose();
      editorRef.current = null;
    };
  }, [language, path]);

  useEffect(() => {
    defineLilkaMonacoTheme(effectiveTheme);
    monaco.editor.setTheme(LILKA_MONACO_THEME_ID);
  }, [effectiveTheme]);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    // React may acknowledge an earlier keystroke after Monaco has advanced.
    // Consume local echoes without resetting the newer text/cursor/undo stack.
    const acknowledged = pendingLocalValuesRef.current.lastIndexOf(value);
    if (acknowledged >= 0) {
      pendingLocalValuesRef.current.splice(0, acknowledged + 1);
      return;
    }
    pendingLocalValuesRef.current = [];
    if (model.getValue() === value) return;
    suppressChangeRef.current = true;
    try {
      model.setValue(value);
    } finally {
      suppressChangeRef.current = false;
    }
  }, [value]);

  return <div ref={containerRef} style={containerStyle} />;
}
