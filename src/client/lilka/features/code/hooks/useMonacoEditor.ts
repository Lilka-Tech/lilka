import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import {
  LILKA_MONACO_THEME_ID,
  monacoColorWithAlpha,
  monacoTokenColor,
  readWorkbenchThemeSnapshot,
  type WorkbenchThemeMode,
} from '@/client/lilka/features/appearance/workbenchTheme';
import { t as uiText } from '@/client/lilka/i18n';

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

export function defineLilkaMonacoTheme(mode: WorkbenchThemeMode): void {
  const colors = readWorkbenchThemeSnapshot(mode);
  const accentSelection = monacoColorWithAlpha(colors.accent, 0.28, mode === 'light' ? '#8f46c738' : '#bd93f942');
  const accentHighlight = monacoColorWithAlpha(colors.accent, 0.16, mode === 'light' ? '#8f46c724' : '#bd93f929');
  const fg3Ghost = monacoColorWithAlpha(colors.fg3, 0.42, mode === 'light' ? '#7c74856b' : '#a1a1a36b');

  monaco.editor.defineTheme(LILKA_MONACO_THEME_ID, {
    base: mode === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: monacoTokenColor(colors.fg4, mode === 'light' ? 'a79faf' : '7f8185') },
      { token: 'keyword', foreground: monacoTokenColor(colors.accent, mode === 'light' ? '8f46c7' : 'bd93f9') },
      { token: 'string', foreground: monacoTokenColor(colors.ok, mode === 'light' ? '2f8a50' : '50fa7b') },
      { token: 'number', foreground: monacoTokenColor(colors.run, mode === 'light' ? '9a6a12' : 'f1fa8c') },
    ],
    colors: {
      'editor.background': colors.bg,
      'editor.foreground': colors.fg,
      'editorLineNumber.foreground': colors.fg4,
      'editorLineNumber.activeForeground': colors.fg2,
      'editorCursor.foreground': colors.accent,
      'editor.selectionBackground': accentSelection,
      'editor.inactiveSelectionBackground': accentHighlight,
      'editor.wordHighlightBackground': accentHighlight,
      'editor.lineHighlightBackground': monacoColorWithAlpha(colors.bg3, 0.72, colors.bg3),
      'editor.lineHighlightBorder': colors.border,
      'editorIndentGuide.background1': colors.border,
      'editorIndentGuide.activeBackground1': colors.borderStrong,
      'editorGutter.background': colors.bg,
      'editorWidget.background': colors.panel,
      'editorWidget.border': colors.border,
      'editorHoverWidget.background': colors.panel,
      'editorHoverWidget.border': colors.border,
      'editorSuggestWidget.background': colors.panel,
      'editorSuggestWidget.border': colors.border,
      'editorSuggestWidget.foreground': colors.fg,
      'editorSuggestWidget.highlightForeground': colors.accent,
      'editorGroup.border': colors.border,
      'editorGroupHeader.tabsBackground': colors.bg2,
      'tab.activeBackground': colors.bg,
      'tab.activeForeground': colors.fg,
      'tab.inactiveBackground': colors.bg2,
      'tab.inactiveForeground': colors.fg3,
      'scrollbarSlider.background': fg3Ghost,
      'scrollbarSlider.hoverBackground': monacoColorWithAlpha(colors.fg3, 0.56, fg3Ghost),
      'scrollbarSlider.activeBackground': monacoColorWithAlpha(colors.fg3, 0.72, fg3Ghost),
      'minimap.background': colors.bg,
      'minimapSlider.background': monacoColorWithAlpha(colors.fg3, 0.22, fg3Ghost),
      'minimapSlider.hoverBackground': monacoColorWithAlpha(colors.fg3, 0.32, fg3Ghost),
      'minimapSlider.activeBackground': monacoColorWithAlpha(colors.fg3, 0.46, fg3Ghost),
      'editorOverviewRuler.border': colors.border,
      focusBorder: colors.accent,
      errorForeground: colors.err,
    },
  });
}

interface UseMonacoEditorOptions {
  onCursorChange?: (line: number, col: number) => void;
  onContentChange?: (path: string, content: string) => void;
}

export function useMonacoEditor(options: UseMonacoEditorOptions = {}) {
  const { effectiveTheme, colorTheme, themeTokens } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map());
  const suppressedChangePathsRef = useRef<Set<string>>(new Set());
  const latestThemeRef = useRef<WorkbenchThemeMode>(effectiveTheme);
  const [isReady, setIsReady] = useState(false);
  latestThemeRef.current = effectiveTheme;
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
    defineLilkaMonacoTheme(latestThemeRef.current);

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

    let cursorChangeDisposable: monaco.IDisposable | null = null;

    cursorChangeDisposable = editor.onDidChangeCursorPosition((e) => {
      options.onCursorChange?.(e.position.lineNumber, e.position.column);
    });

    editor.addAction({
      id: 'add-to-chat',
      label: uiText('code.add.selection.to.chat.ai.2e3bfa'),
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
      cursorChangeDisposable?.dispose();
      editor.dispose();
      for (const model of modelsRef.current.values()) model.dispose();
      modelsRef.current.clear();
    };
  }, [options.onCursorChange]);

  useEffect(() => {
    void themeSignature;
    const frame = requestAnimationFrame(() => {
      defineLilkaMonacoTheme(effectiveTheme);
      monaco.editor.setTheme(LILKA_MONACO_THEME_ID);
    });
    return () => cancelAnimationFrame(frame);
  }, [effectiveTheme, themeSignature]);

  const getOrCreateModel = useCallback(
    (path: string, content: string, language: string): monaco.editor.ITextModel => {
      let model = modelsRef.current.get(path);
      if (!model) {
        const uri = toVirtualUri(path);
        model = monaco.editor.createModel(content, language, uri);
        model.onDidChangeContent(() => {
          if (suppressedChangePathsRef.current.has(path)) return;
          options.onContentChange?.(path, model?.getValue() ?? '');
        });
        modelsRef.current.set(path, model);
      }
      return model;
    },
    [options.onContentChange],
  );

  const openFile = useCallback(
    (path: string, content: string, language: string) => {
      if (!editorRef.current) return;

      const model = getOrCreateModel(path, content, language);

      editorRef.current.setModel(model);
      editorRef.current.updateOptions({ readOnly: path.startsWith('__lilka-scratch__/') });
    },
    [getOrCreateModel],
  );

  const replaceFileContent = useCallback(
    (path: string, content: string, language: string) => {
      const model = getOrCreateModel(path, content, language);
      if (model.getValue() === content) return;
      suppressedChangePathsRef.current.add(path);
      try {
        model.setValue(content);
      } finally {
        suppressedChangePathsRef.current.delete(path);
      }
    },
    [getOrCreateModel],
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

  return { containerRef, editorRef, isReady, openFile, closeFile, getContent, replaceFileContent };
}
