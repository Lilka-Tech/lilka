import type * as Monaco from 'monaco-editor';
import { useEffect, useId, useMemo, useRef } from 'react';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { LILKA_MONACO_THEME_ID, type WorkbenchThemeMode } from '@/client/lilka/features/appearance/workbenchTheme';
import { attachMonacoSelectionComment } from '@/client/lilka/features/code/utils/attachMonacoSelectionComment';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './MonacoCodeEditor.module.css';

export interface MonacoCodeEditorProps {
  value: string;
  onChange?: (nextValue: string) => void;
  onSave?: () => void;
  language?: 'typescript' | 'javascript' | 'json' | 'yaml' | 'markdown';
  /** Virtual path used to scope Monaco's model URI (enables @dotagents/sdk TypeScript resolution). */
  filePath?: string;
  ariaLabel?: string;
  readOnly?: boolean;
  height?: number | string;
}

function isHeadlessDomTest(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  if (/HappyDOM|jsdom/i.test(navigator.userAgent)) return true;
  return typeof ResizeObserver === 'undefined';
}

function sanitizeVirtualPath(filePath: string | undefined, language: string, uniqueId: string): string {
  const ext = language === 'json' ? 'json' : language === 'yaml' ? 'yaml' : language === 'markdown' ? 'md' : 'ts';
  const cleaned = (filePath ?? `untitled.${ext}`)
    .replaceAll('\\', '/')
    .replace(/^\/+/, '')
    .replace(/[^a-zA-Z0-9/._-]/g, '_');
  const hasExt = /\.[a-z0-9]+$/i.test(cleaned);
  return `file:///dotagents-editor/${uniqueId}/${hasExt ? cleaned : `${cleaned}.${ext}`}`;
}

/**
 * Reusable Monaco-backed code editor with syntax highlighting, line numbers,
 * Lilka theme sync, and `@dotagents/sdk` TypeScript IntelliSense.
 */
export function MonacoCodeEditor({
  value,
  onChange,
  onSave,
  language = 'typescript',
  filePath,
  ariaLabel,
  readOnly = false,
  height = 340,
}: MonacoCodeEditorProps) {
  const { effectiveTheme, colorTheme, themeTokens } = useTheme();
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const hostRef = useRef<HTMLDivElement | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const defineThemeRef = useRef<((mode: WorkbenchThemeMode) => void) | null>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const latestThemeRef = useRef<WorkbenchThemeMode>(effectiveTheme);
  const latestValueRef = useRef(value);
  const latestReadOnlyRef = useRef(readOnly);
  const suppressingChangeRef = useRef(false);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  latestThemeRef.current = effectiveTheme;
  latestValueRef.current = value;
  latestReadOnlyRef.current = readOnly;

  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value]);
  const headless = isHeadlessDomTest();
  const modelUriString = useMemo(() => sanitizeVirtualPath(filePath, language, instanceId), [filePath, language, instanceId]);

  useEffect(() => {
    void colorTheme;
    void themeTokens;
    if (headless || !monacoRef.current || !defineThemeRef.current) return;
    defineThemeRef.current(effectiveTheme);
    monacoRef.current.editor.setTheme(LILKA_MONACO_THEME_ID);
  }, [headless, effectiveTheme, colorTheme, themeTokens]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: value is synchronized via dedicated effect below without recreating the Monaco instance
  useEffect(() => {
    if (headless || !hostRef.current) return;

    let cancelled = false;
    let cleanup: (() => void) | null = null;

    void (async () => {
      const [monaco, { defineLilkaMonacoTheme }] = await Promise.all([
        import('monaco-editor'),
        import('@/client/lilka/features/code/hooks/useMonacoEditor.js'),
      ]);
      if (cancelled || !hostRef.current) return;

      monacoRef.current = monaco;
      defineThemeRef.current = defineLilkaMonacoTheme;
      defineLilkaMonacoTheme(latestThemeRef.current);

      const initialValue = latestValueRef.current;
      const uri = monaco.Uri.parse(modelUriString);
      const existing = monaco.editor.getModel(uri);
      const model = existing ?? monaco.editor.createModel(initialValue, language, uri);
      if (existing && existing.getValue() !== initialValue) {
        existing.setValue(initialValue);
      }
      modelRef.current = model;

      const editor = monaco.editor.create(hostRef.current, {
        model,
        theme: LILKA_MONACO_THEME_ID,
        readOnly: latestReadOnlyRef.current,
        lineNumbers: 'on',
        lineNumbersMinChars: 3,
        glyphMargin: false,
        folding: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        fontSize: 12.5,
        lineHeight: 20,
        fontFamily: 'var(--lk-ff-mono), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        tabSize: 2,
        insertSpaces: true,
        wordWrap: 'off',
        renderLineHighlight: 'line',
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        padding: { top: 10, bottom: 10 },
        ariaLabel: ariaLabel ?? filePath ?? 'Code editor',
        scrollbar: {
          verticalScrollbarSize: 8,
          horizontalScrollbarSize: 8,
        },
      });
      editorRef.current = editor;

      const contentSub = model.onDidChangeContent(() => {
        if (suppressingChangeRef.current) return;
        onChangeRef.current?.(model.getValue());
      });

      const selectionCommentBridge = attachMonacoSelectionComment(editor, () => ({
        id: `monaco-code-editor:${instanceId}`,
        sourceLabel: filePath ?? ariaLabel ?? `source.${language === 'json' ? 'json' : 'ts'}`,
      }));

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        onSaveRef.current?.();
      });

      cleanup = () => {
        selectionCommentBridge.dispose();
        contentSub.dispose();
        editor.dispose();
        if (!model.isDisposed()) model.dispose();
        editorRef.current = null;
        modelRef.current = null;
      };
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [headless, modelUriString, language]);

  useEffect(() => {
    const model = modelRef.current;
    if (!model || model.isDisposed()) return;
    if (model.getValue() === value) return;
    suppressingChangeRef.current = true;
    try {
      const editor = editorRef.current;
      const selection = editor?.getSelection() ?? null;
      model.setValue(value);
      if (selection && editor) editor.setSelection(selection);
    } finally {
      suppressingChangeRef.current = false;
    }
  }, [value]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly });
  }, [readOnly]);

  const langBadge = language === 'typescript' ? 'TS' : language === 'json' ? 'JSON' : language.toUpperCase();

  return (
    <div className={styles.wrapper} data-monaco-code-editor={language}>
      <div className={styles.header}>
        <span className={styles.headerPath}>{filePath ?? ariaLabel ?? `source.${language === 'json' ? 'json' : 'ts'}`}</span>
        <span className={styles.headerMeta}>
          <span>{langBadge}</span>
          <span>
            {lineCount} {lineCount === 1 ? 'linha' : 'linhas'}
          </span>
          {readOnly ? <span>{uiText('marketplace.detail.readOnly')}</span> : null}
        </span>
      </div>

      {headless ? (
        <div className={styles.fallbackWrap}>
          <div className={styles.fallbackGutter} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, index) => String(index + 1)).join('\n')}
          </div>
          <textarea
            aria-label={ariaLabel ?? filePath}
            className={styles.fallbackTextarea}
            style={{ minHeight: height }}
            spellCheck={false}
            readOnly={readOnly}
            value={value}
            onChange={(event) => onChange?.(event.target.value)}
          />
        </div>
      ) : (
        <div ref={hostRef} className={styles.editorHost} style={{ height }} />
      )}
    </div>
  );
}
