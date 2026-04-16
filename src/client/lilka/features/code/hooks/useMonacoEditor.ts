import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { useCallback, useEffect, useRef, useState } from 'react';

self.MonacoEnvironment = {
  getWorker(_: unknown, label: string) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

interface UseMonacoEditorOptions {
  onCursorChange?: (line: number, col: number) => void;
  onContentChange?: (path: string, content: string) => void;
}

export function useMonacoEditor(options: UseMonacoEditorOptions = {}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map());
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;

    const editor = monaco.editor.create(containerRef.current, {
      theme: 'vs-dark',
      automaticLayout: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderWhitespace: 'selection',
      tabSize: 2,
      lineNumbers: 'on',
      wordWrap: 'off',
      cursorBlinking: 'smooth',
      smoothScrolling: true,
      padding: { top: 8, bottom: 8 },
    });

    editor.onDidChangeCursorPosition((e) => {
      options.onCursorChange?.(e.position.lineNumber, e.position.column);
    });

    editorRef.current = editor;
    setIsReady(true);

    return () => {
      editor.dispose();
      for (const model of modelsRef.current.values()) model.dispose();
      modelsRef.current.clear();
    };
  }, [options.onCursorChange]);

  const openFile = useCallback(
    (path: string, content: string, language: string) => {
      if (!editorRef.current) return;

      let model = modelsRef.current.get(path);
      if (!model) {
        const uri = monaco.Uri.file(path);
        model = monaco.editor.createModel(content, language, uri);
        model.onDidChangeContent(() => {
          options.onContentChange?.(path, model?.getValue() ?? '');
        });
        modelsRef.current.set(path, model);
      }

      editorRef.current.setModel(model);
    },
    [options.onContentChange],
  );

  const closeFile = useCallback((path: string) => {
    const model = modelsRef.current.get(path);
    if (model) {
      model.dispose();
      modelsRef.current.delete(path);
    }
  }, []);

  const getContent = useCallback((path: string): string | null => {
    return modelsRef.current.get(path)?.getValue() ?? null;
  }, []);

  return { containerRef, editorRef, isReady, openFile, closeFile, getContent };
}
