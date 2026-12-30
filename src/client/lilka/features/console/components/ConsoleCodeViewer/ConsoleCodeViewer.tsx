import { common, createLowlight } from 'lowlight';
import { type ReactNode, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { detectEditorLanguage } from '@/client/lilka/features/code/utils/detectEditorLanguage';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConsoleCodeViewer.module.css';

const highlighter = createLowlight(common);
type HighlightNode = ReturnType<typeof highlighter.highlight>['children'][number];

const MAX_HIGHLIGHT_BYTES = 150_000;

export function resolveConsoleCodeLanguage(filePath?: string | null, runtime?: string | null, code?: string): string {
  if (filePath) {
    const detected = detectEditorLanguage(filePath);
    const normalized = detected === 'shell' ? 'bash' : detected === 'mdx' ? 'markdown' : detected;
    if (normalized !== 'plaintext' && highlighter.registered(normalized)) return normalized;
  }

  const normalizedRuntime = runtime?.trim().toLowerCase() ?? '';
  if (normalizedRuntime) {
    if (normalizedRuntime === 'bun' || normalizedRuntime === 'node' || normalizedRuntime === 'deno' || normalizedRuntime === 'ts') return 'typescript';
    if (normalizedRuntime === 'js' || normalizedRuntime === 'javascript') return 'javascript';
    if (normalizedRuntime === 'sh' || normalizedRuntime === 'bash' || normalizedRuntime === 'zsh' || normalizedRuntime === 'shell') return 'bash';
    if (normalizedRuntime === 'python' || normalizedRuntime === 'py') return 'python';
    if (highlighter.registered(normalizedRuntime)) return normalizedRuntime;
  }

  const sample = code?.trimStart() ?? '';
  if (/^(export\s+|import\s+|interface\s+|type\s+|const\s+|async\s+function)/.test(sample)) return 'typescript';
  if (/^#!\/.*(bash|sh|zsh)/.test(sample)) return 'bash';
  if (/^#!\/.*python/.test(sample)) return 'python';
  if (/^\{[\s\S]*\}$/.test(sample)) return 'json';
  if (/^[a-zA-Z0-9_-]+\s*:/m.test(sample) && !sample.includes(';')) return 'yaml';

  return 'plaintext';
}

function renderHastNodes(nodes: HighlightNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === 'text') return node.value;
    if (node.type === 'element') {
      const className = Array.isArray(node.properties.className) ? node.properties.className.join(' ') : undefined;
      return (
        <span key={key} className={className}>
          {renderHastNodes(node.children as HighlightNode[], key)}
        </span>
      );
    }
    return null;
  });
}

function splitHighlightedLines(code: string, language: string): ReactNode[][] {
  if (language === 'plaintext' || !highlighter.registered(language) || code.length > MAX_HIGHLIGHT_BYTES) {
    return code.split('\n').map((line) => [line]);
  }
  const tree = highlighter.highlight(language, code);
  const lines: ReactNode[][] = [[]];
  let spanCounter = 0;

  function appendText(text: string, className: string | undefined): void {
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (i > 0) lines.push([]);
      if (!part) continue;
      spanCounter += 1;
      lines[lines.length - 1].push(
        className ? (
          <span key={`s${spanCounter}`} className={className}>
            {part}
          </span>
        ) : (
          part
        ),
      );
    }
  }

  function visit(node: HighlightNode, inheritedClass?: string): void {
    if (node.type === 'text') {
      appendText(node.value, inheritedClass);
      return;
    }
    if (node.type === 'element') {
      const nodeClasses = Array.isArray(node.properties.className) ? node.properties.className : [];
      const merged = [inheritedClass, ...nodeClasses].filter(Boolean).join(' ') || undefined;
      for (const child of node.children as HighlightNode[]) {
        visit(child, merged);
      }
    }
  }

  for (const child of tree.children) {
    visit(child);
  }
  return lines;
}

export interface ConsoleCodeViewerProps {
  code: string;
  filePath?: string | null;
  runtime?: string | null;
  title?: string;
  variant?: 'panel' | 'compact';
  maxLines?: number;
}

export function ConsoleCodeViewer({ code, filePath, runtime, title, variant = 'panel', maxLines }: ConsoleCodeViewerProps) {
  const [copied, setCopied] = useState(false);

  const visibleCode = useMemo(() => {
    if (!maxLines || maxLines <= 0) return code;
    return code.split('\n').slice(0, maxLines).join('\n');
  }, [code, maxLines]);

  const language = useMemo(() => resolveConsoleCodeLanguage(filePath, runtime, visibleCode), [filePath, runtime, visibleCode]);

  const highlightedLines = useMemo(() => {
    if (variant === 'compact') {
      if (language === 'plaintext' || !highlighter.registered(language) || visibleCode.length > MAX_HIGHLIGHT_BYTES) {
        return null;
      }
      return renderHastNodes(highlighter.highlight(language, visibleCode).children, 'c');
    }
    return splitHighlightedLines(visibleCode, language);
  }, [language, variant, visibleCode]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  if (variant === 'compact') {
    return (
      <div className={`${styles.compactRoot} ${styles.syntax}`}>
        <div className={styles.compactHeader}>
          <span className={styles.languagePill}>{language}</span>
        </div>
        <pre className={styles.compactPre}>
          <code>{highlightedLines ?? visibleCode}</code>
        </pre>
      </div>
    );
  }

  const lines = highlightedLines as ReactNode[][];

  return (
    <section className={`${styles.panelRoot} ${styles.syntax}`}>
      <div className={styles.panelHeader}>
        <div className={styles.panelHeaderLeft}>
          {title ? <span className={styles.panelTitle}>{title}</span> : null}
          {filePath ? <span className={styles.panelPath}>{filePath}</span> : null}
        </div>
        <div className={styles.panelHeaderRight}>
          <span className={styles.languagePill}>{language}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleCopy()}
            leftIcon={<Icon name={copied ? 'Check' : 'Copy'} size="sm" />}
            aria-label={copied ? uiText('console.code.copied') : uiText('console.code.copy')}
          >
            {copied ? uiText('console.code.copied') : uiText('console.code.copy')}
          </Button>
        </div>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard-scrollable code viewport */}
      <section className={styles.codeScroll} tabIndex={0} aria-label={title ?? filePath ?? language}>
        <pre className={styles.panelPre}>
          <code>
            {lines.map((lineNodes, idx) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: stable line-numbered code output
              <span key={idx} className={styles.codeLine}>
                <span className={styles.lineNumber} aria-hidden="true">
                  {idx + 1}
                </span>
                <span className={styles.lineContent}>{lineNodes.length > 0 ? lineNodes : '\u00a0'}</span>
              </span>
            ))}
          </code>
        </pre>
      </section>
    </section>
  );
}
