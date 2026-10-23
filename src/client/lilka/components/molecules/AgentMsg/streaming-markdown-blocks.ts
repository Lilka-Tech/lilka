/** Streaming policy: cache independent paragraphs/headings/closed fences only.
 * Lists, HTML, references and tables can change earlier nodes: keep them together.
 * Final rendering always uses the complete CommonMark/GFM source.
 */
export function streamingMarkdownBlocks(source: string): { completed: string[]; active: string } {
  if (/(?:^|\n)(?: {4}|\t)/.test(source) || /(^|\n)[ \t]*(?:>|[-+*][ \t]|\d+[.)][ \t]|<|\[)|\[|\|/m.test(source)) return { completed: [], active: source };
  const completed: string[] = [];
  let start = 0;
  let lineStart = 0;
  let fence: { character: string; length: number } | null = null;
  for (let index = 0; index < source.length; index++) {
    if (source[index] !== '\n') continue;
    const line = source.slice(lineStart, index);
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (match) {
      if (!fence) fence = { character: match[1][0], length: match[1].length };
      else if (match[1][0] === fence.character && match[1].length >= fence.length && !match[2].trim()) fence = null;
    }
    if (!fence && !line.trim() && index > start) {
      completed.push(source.slice(start, index + 1));
      start = index + 1;
    }
    lineStart = index + 1;
  }
  return { completed, active: source.slice(start) };
}
