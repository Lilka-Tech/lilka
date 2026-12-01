import { common, createLowlight } from 'lowlight';
import { detectEditorLanguage } from '@/client/lilka/features/code/utils/detectEditorLanguage';
import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';

const highlighter = createLowlight(common);
type HighlightNode = ReturnType<typeof highlighter.highlight>['children'][number];

export interface DiffSyntaxToken {
  text: string;
  start: number;
  end: number;
  className: string;
}

function highlightLines(source: string, language: string): DiffSyntaxToken[][] {
  const lines: DiffSyntaxToken[][] = [[]];
  let offset = 0;
  function visit(node: HighlightNode, inheritedClasses = ''): void {
    if (node.type === 'text') {
      const parts = node.value.split('\n');
      parts.forEach((text, index) => {
        if (index > 0) {
          lines.push([]);
          offset = 0;
        }
        if (text) lines[lines.length - 1].push({ text, start: offset, end: offset + text.length, className: inheritedClasses });
        offset += text.length;
      });
    } else if (node.type === 'element') {
      const classes = [inheritedClasses, ...(Array.isArray(node.properties.className) ? node.properties.className : [])].filter(Boolean).join(' ');
      for (const child of node.children) visit(child, classes);
    }
  }
  for (const node of highlighter.highlight(language, source).children) visit(node);
  return lines;
}

/** Tokenize each side separately so deleted comments/strings cannot color added code. */
export function highlightDiffLines(lines: DiffLine[], filePath: string): DiffSyntaxToken[][] {
  // Generated/minified files can trigger disproportionate grammar work. Keep
  // their text intact and skip decorative highlighting beyond this budget.
  if (lines.length > 4000 || lines.reduce((total, line) => total + line.content.length, 0) > 200_000 || lines.some((line) => line.content.length > 10_000)) {
    return lines.map(() => []);
  }
  const detected = detectEditorLanguage(filePath);
  const language = detected === 'shell' ? 'bash' : detected === 'mdx' ? 'markdown' : detected;
  if (language === 'plaintext' || !highlighter.registered(language)) return lines.map(() => []);
  const before = highlightLines(
    lines
      .filter((line) => line.type !== '+')
      .map((line) => line.content)
      .join('\n'),
    language,
  );
  const after = highlightLines(
    lines
      .filter((line) => line.type !== '-')
      .map((line) => line.content)
      .join('\n'),
    language,
  );
  let oldIndex = 0;
  let newIndex = 0;
  return lines.map((line) => {
    const tokens = line.type === '-' ? before[oldIndex] : after[newIndex];
    if (line.type !== '+') oldIndex++;
    if (line.type !== '-') newIndex++;
    return tokens ?? [];
  });
}
