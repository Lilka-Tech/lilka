import { A2UI_JSON_FENCE_OPEN, A2UI_JSONL_FENCE_OPEN, MARKDOWN_FENCE_CLOSE } from './constants';

/** Removes completed A2UI fences from persisted markdown for display and export. */
export function stripA2uiFencesFromMarkdown(text: string): string {
  let result = text;
  for (const open of [A2UI_JSONL_FENCE_OPEN, A2UI_JSON_FENCE_OPEN]) {
    result = stripFencePair(result, open);
  }
  return result.replace(/\n{3,}/g, '\n\n').trim();
}

function stripFencePair(text: string, open: string): string {
  let output = '';
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf(open, cursor);
    if (start === -1) {
      output += text.slice(cursor);
      break;
    }
    output += text.slice(cursor, start);
    const afterOpen = start + open.length;
    const close = text.indexOf(MARKDOWN_FENCE_CLOSE, afterOpen);
    if (close === -1) {
      output += text.slice(start);
      break;
    }
    cursor = close + MARKDOWN_FENCE_CLOSE.length;
    if (text[cursor] === '\n') cursor += 1;
  }
  return output;
}
