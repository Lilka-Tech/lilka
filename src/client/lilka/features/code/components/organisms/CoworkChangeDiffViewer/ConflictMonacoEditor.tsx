import * as monaco from 'monaco-editor';
import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { LILKA_MONACO_THEME_ID } from '@/client/lilka/features/appearance/workbenchTheme';
import { defineLilkaMonacoTheme } from '@/client/lilka/features/code/hooks/useMonacoEditor';
import { detectEditorLanguage } from '@/client/lilka/features/code/utils/detectEditorLanguage';

export function ConflictMonacoEditor({
  editorKey,
  content,
  normalizedPath,
  readOnly = false,
  disabled = false,
  onChange,
}: {
  editorKey: string;
  content: string;
  normalizedPath: string;
  readOnly?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const suppressChangesRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const { effectiveTheme, colorTheme, themeTokens } = useTheme();
  const language = useMemo(() => detectEditorLanguage(normalizedPath), [normalizedPath]);
  const themeSignature = useMemo(
    () =>
      `${colorTheme?.id ?? 'builtin'}:${effectiveTheme}:${Object.entries(themeTokens)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}:${value}`)
        .join('|')}`,
    [colorTheme?.id, effectiveTheme, themeTokens],
  );

  useEffect(() => {
    if (!containerRef.current) return;
    defineLilkaMonacoTheme(effectiveTheme);
    const uri = monaco.Uri.parse(`conflict://${editorKey}`);
    const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(content, language, uri);
    const editor = monaco.editor.create(containerRef.current, {
      model,
      theme: LILKA_MONACO_THEME_ID,
      automaticLayout: true,
      fontSize: 12,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      wordWrap: 'off',
      readOnly: readOnly || disabled,
      padding: { top: 12, bottom: 12 },
      lineNumbers: 'on',
    });
    const subscription = model.onDidChangeContent(() => {
      if (suppressChangesRef.current) return;
      onChangeRef.current(model.getValue());
    });
    editorRef.current = editor;
    return () => {
      subscription.dispose();
      editor.dispose();
      if (monaco.editor.getModel(uri)) model.dispose();
      editorRef.current = null;
    };
  }, [editorKey, language, content, disabled, effectiveTheme, readOnly]);

  useEffect(() => {
    void themeSignature;
    defineLilkaMonacoTheme(effectiveTheme);
    monaco.editor.setTheme(LILKA_MONACO_THEME_ID);
  }, [effectiveTheme, themeSignature]);

  useEffect(() => {
    const uri = monaco.Uri.parse(`conflict://${editorKey}`);
    const model = monaco.editor.getModel(uri);
    if (!model || model.getValue() === content) return;
    suppressChangesRef.current = true;
    try {
      model.setValue(content);
    } finally {
      suppressChangesRef.current = false;
    }
  }, [content, editorKey]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: readOnly || disabled });
  }, [disabled, readOnly]);

  const containerStyle: CSSProperties = {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    width: '100%',
    background: 'var(--lk-bg)',
  };

  return <div ref={containerRef} role="region" style={containerStyle} aria-label={`Editor Monaco ${normalizedPath}`} />;
}
