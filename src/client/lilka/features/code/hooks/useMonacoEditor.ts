import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import {
  LILKA_MONACO_THEME_ID,
  monacoColorWithAlpha,
  monacoEditorColor,
  monacoTokenColor,
  readWorkbenchThemeSnapshot,
  type WorkbenchThemeMode,
} from '@/client/lilka/features/appearance/workbenchTheme';
import { t as uiText } from '@/client/lilka/i18n';
import { attachMonacoSelectionComment } from '../utils/attachMonacoSelectionComment';
import { monacoModelPath, monacoPublicFilePath, originalModelPath } from '../utils/monacoModelIdentity';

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
    '@dotagents/sdk': ['/node_modules/@dotagents/sdk/index.ts'],
    '@agents/*': ['/node_modules/@agents/*'],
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

export function defineLilkaMonacoTheme(mode: WorkbenchThemeMode): void {
  const colors = readWorkbenchThemeSnapshot(mode);
  const fb =
    mode === 'light'
      ? {
          bg: '#f2f2f2',
          bg2: '#e8e8e8',
          bg3: '#dcdcdc',
          panel: '#ffffff',
          border: '#d4d4d4',
          borderStrong: '#a8a8a8',
          fg: '#000000',
          fg2: '#262626',
          fg3: '#525252',
          fg4: '#666666',
          accent: '#386641',
          err: '#b83232',
        }
      : {
          bg: '#000000',
          bg2: '#0a0a0a',
          bg3: '#181818',
          panel: '#111111',
          border: '#1f1f1f',
          borderStrong: '#2e2e2e',
          fg: '#f2f2f2',
          fg2: '#c8c8c8',
          fg3: '#8a8a8a',
          fg4: '#666666',
          accent: '#cbd500',
          err: '#e05252',
        };
  const bg = monacoEditorColor(colors.bg, fb.bg);
  const bg2 = monacoEditorColor(colors.bg2, fb.bg2);
  const bg3 = monacoEditorColor(colors.bg3, fb.bg3);
  const panel = monacoEditorColor(colors.panel, fb.panel);
  const border = monacoEditorColor(colors.border, fb.border);
  const borderStrong = monacoEditorColor(colors.borderStrong, fb.borderStrong);
  const fg = monacoEditorColor(colors.fg, fb.fg);
  const fg2 = monacoEditorColor(colors.fg2, fb.fg2);
  const fg3 = monacoEditorColor(colors.fg3, fb.fg3);
  const fg4 = monacoEditorColor(colors.fg4, fb.fg4);
  const accent = mode === 'light' ? monacoEditorColor(colors.ok, fb.accent) : monacoEditorColor(colors.accent, fb.accent);
  const err = monacoEditorColor(colors.err, fb.err);
  const accentSelection = monacoColorWithAlpha(accent, 0.28, mode === 'light' ? '#38664147' : '#cbd50047');
  const accentHighlight = monacoColorWithAlpha(accent, 0.16, mode === 'light' ? '#38664129' : '#cbd50029');
  const fg3Ghost = monacoColorWithAlpha(fg3, 0.42, mode === 'light' ? '#5252526b' : '#8a8a8a6b');

  monaco.editor.defineTheme(LILKA_MONACO_THEME_ID, {
    base: mode === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: monacoTokenColor(fg4, '666666') },
      { token: 'keyword', foreground: monacoTokenColor(accent, mode === 'light' ? '386641' : 'cbd500') },
      { token: 'string', foreground: monacoTokenColor(colors.ok, mode === 'light' ? '386641' : '5fb372') },
      { token: 'number', foreground: monacoTokenColor(colors.run, mode === 'light' ? '5c6100' : 'cbd500') },
    ],
    colors: {
      'editor.background': bg,
      'editor.foreground': fg,
      'editorLineNumber.foreground': fg4,
      'editorLineNumber.activeForeground': fg2,
      'editorCursor.foreground': accent,
      'editor.selectionBackground': accentSelection,
      'editor.inactiveSelectionBackground': accentHighlight,
      'editor.wordHighlightBackground': accentHighlight,
      'editor.lineHighlightBackground': monacoColorWithAlpha(bg3, 0.72, bg3),
      'editor.lineHighlightBorder': border,
      'editorIndentGuide.background1': border,
      'editorIndentGuide.activeBackground1': borderStrong,
      'editorGutter.background': bg,
      'editorWidget.background': panel,
      'editorWidget.border': border,
      'editorHoverWidget.background': panel,
      'editorHoverWidget.border': border,
      'editorSuggestWidget.background': panel,
      'editorSuggestWidget.border': border,
      'editorSuggestWidget.foreground': fg,
      'editorSuggestWidget.highlightForeground': accent,
      'editorGroup.border': border,
      'editorGroupHeader.tabsBackground': bg2,
      'tab.activeBackground': bg,
      'tab.activeForeground': fg,
      'tab.inactiveBackground': bg2,
      'tab.inactiveForeground': fg3,
      'scrollbarSlider.background': fg3Ghost,
      'scrollbarSlider.hoverBackground': monacoColorWithAlpha(fg3, 0.56, fg3Ghost),
      'scrollbarSlider.activeBackground': monacoColorWithAlpha(fg3, 0.72, fg3Ghost),
      'minimap.background': bg,
      'minimapSlider.background': monacoColorWithAlpha(fg3, 0.22, fg3Ghost),
      'minimapSlider.hoverBackground': monacoColorWithAlpha(fg3, 0.32, fg3Ghost),
      'minimapSlider.activeBackground': monacoColorWithAlpha(fg3, 0.46, fg3Ghost),
      'editorOverviewRuler.border': border,
      focusBorder: accent,
      errorForeground: err,
    },
  });
}

interface UseMonacoEditorOptions {
  active?: boolean;
  onCursorChange?: (line: number, col: number) => void;
  onContentChange?: (path: string, content: string) => void;
}

export function useMonacoEditor(options: UseMonacoEditorOptions = {}) {
  const { effectiveTheme, colorTheme, themeTokens } = useTheme();
  const instanceId = useId();
  const optionsRef = useRef(options);
  optionsRef.current = options;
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
      automaticLayout: false,
      fontSize: 13,
      fontFamily: '"DM Mono", ui-monospace, monospace',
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
      optionsRef.current.onCursorChange?.(e.position.lineNumber, e.position.column);
    });

    const selectionCommentBridge = attachMonacoSelectionComment(editor, (model) => {
      const path = originalModelPath(modelsRef.current, model);
      if (!path) return null;
      const publicPath = monacoPublicFilePath(path);
      return { id: `monaco:${instanceId}:${publicPath}`, sourceLabel: publicPath };
    });

    editor.addAction({
      id: 'add-to-chat',
      label: uiText('code.add.selection.to.chat.ai.2e3bfa'),
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyL],
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1.5,
      run: (ed) => {
        if (selectionCommentBridge.openForCurrentSelection()) return;
        const selection = ed.getSelection();
        const model = ed.getModel();
        if (selection && model) {
          const text = model.getValueInRange(selection);
          if (text) {
            const path = originalModelPath(modelsRef.current, model);
            if (!path) return;
            // Internal model namespaces must never escape into chat attachments.
            window.dispatchEvent(
              new CustomEvent('lilka:ai:add-to-chat', {
                detail: { text, uri: monaco.Uri.file(monacoPublicFilePath(path)).toString() },
              }),
            );
          }
        }
      },
    });

    editorRef.current = editor;
    setIsReady(true);

    return () => {
      selectionCommentBridge.dispose();
      cursorChangeDisposable?.dispose();
      editorRef.current = null;
      editor.dispose();
      for (const model of modelsRef.current.values()) model.dispose();
      modelsRef.current.clear();
    };
  }, [instanceId]);

  useEffect(() => {
    const editor = editorRef.current;
    const container = containerRef.current;
    if (!editor || !container || options.active === false) return;
    editor.layout();
    let observing = true;
    const observer = new ResizeObserver(() => {
      if (observing) editor.layout();
    });
    observer.observe(container);
    return () => {
      observing = false;
      observer.disconnect();
    };
  }, [options.active]);

  useEffect(() => {
    void themeSignature;
    if (options.active === false) return;
    const frame = requestAnimationFrame(() => {
      defineLilkaMonacoTheme(effectiveTheme);
      monaco.editor.setTheme(LILKA_MONACO_THEME_ID);
    });
    return () => cancelAnimationFrame(frame);
  }, [effectiveTheme, themeSignature, options.active]);

  const getOrCreateModel = useCallback(
    (path: string, content: string, language: string): monaco.editor.ITextModel => {
      let model = modelsRef.current.get(path);
      if (!model) {
        // Monaco model URIs are global, while each mounted editor owns its models.
        const uri = monaco.Uri.file(monacoModelPath(path, instanceId));
        model = monaco.editor.createModel(content, language, uri);
        model.onDidChangeContent(() => {
          if (suppressedChangePathsRef.current.has(path)) return;
          optionsRef.current.onContentChange?.(path, model?.getValue() ?? '');
        });
        modelsRef.current.set(path, model);
      }
      return model;
    },
    [instanceId],
  );

  const openFile = useCallback(
    (path: string, content: string, language: string) => {
      if (!editorRef.current) return;

      const model = getOrCreateModel(path, content, language);

      editorRef.current.setModel(model);
      editorRef.current.updateOptions({ readOnly: false });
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
