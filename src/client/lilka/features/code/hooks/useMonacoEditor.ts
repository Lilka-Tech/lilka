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

const compilerOptions: monaco.typescript.CompilerOptions = {
  target: monaco.typescript.ScriptTarget.ESNext,
  module: monaco.typescript.ModuleKind.ESNext,
  moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
  jsx: monaco.typescript.JsxEmit.ReactJSX,
  baseUrl: '/',
  paths: {
    '@/*': ['/src/*'],
    '@client/*': ['/src/client/*'],
    '@server/*': ['/src/server/*'],
  },
  allowNonTsExtensions: true,
  allowJs: true,
  esModuleInterop: true,
  allowSyntheticDefaultImports: true,
  skipLibCheck: true,
  strict: true,
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
};

const diagnosticsOptions: monaco.typescript.DiagnosticsOptions = {
  noSemanticValidation: false,
  noSyntaxValidation: false,
  diagnosticCodesToIgnore: [2307, 2792],
};

monaco.typescript.typescriptDefaults.setCompilerOptions(compilerOptions);
monaco.typescript.javascriptDefaults.setCompilerOptions(compilerOptions);
monaco.typescript.typescriptDefaults.setDiagnosticsOptions(diagnosticsOptions);
monaco.typescript.javascriptDefaults.setDiagnosticsOptions(diagnosticsOptions);

function toVirtualUri(path: string): monaco.Uri {
  const srcIndex = path.indexOf('/src/');
  if (srcIndex >= 0) return monaco.Uri.file(path.slice(srcIndex));
  if (path.startsWith('~/')) return monaco.Uri.file(path.slice(1));
  return monaco.Uri.file(path);
}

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
      minimap: { enabled: true, scale: 0.75 },
      scrollBeyondLastLine: false,
      renderWhitespace: 'selection',
      tabSize: 2,
      lineNumbers: 'on',
      wordWrap: 'off',
      cursorBlinking: 'smooth',
      smoothScrolling: true,
      padding: { top: 16, bottom: 16 },
    });

    editor.onDidChangeCursorPosition((e) => {
      options.onCursorChange?.(e.position.lineNumber, e.position.column);
    });

    editor.addAction({
      id: 'add-to-chat',
      label: 'Adicionar Seleção ao Chat (AI)',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyL],
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1.5,
      run: (ed) => {
        const selection = ed.getSelection();
        const model = ed.getModel();
        if (selection && model) {
          const text = model.getValueInRange(selection);
          if (text) {
            // Emite um evento global que o painel de chat pode escutar
            window.dispatchEvent(
              new CustomEvent('lilka:ai:add-to-chat', {
                detail: { text, uri: model.uri.toString() },
              }),
            );
          }
        }
      },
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
        const uri = toVirtualUri(path);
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
