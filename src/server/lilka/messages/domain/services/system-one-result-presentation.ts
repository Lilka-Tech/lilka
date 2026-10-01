/**
 * Renders a tool result as the user-facing answer for System 1. Because System 1 cannot generate
 * free prose, when a run delivers a tool result directly it must still be *readable* rather than an
 * unreadable one-line `JSON.stringify` blob — AND it must survive Markdown rendering in the chat.
 *
 * The chat renders assistant text as GitHub-flavored Markdown, where a single `\n` between lines is
 * NOT a line break: consecutive lines collapse into one paragraph. Raw tool output (e.g. `git status`)
 * uses single newlines, so rendering it as prose loses its line structure. To preserve the exact
 * formatting, multi-line string output and structured (object/array) results are wrapped in a fenced
 * code block, which Markdown renders verbatim (newlines and whitespace intact). A single-line string
 * needs no fence and is returned as-is.
 */

/** A code fence whose backtick run is longer than any backtick run inside the content, so it cannot be broken by embedded backticks. */
function fence(body: string, info = ''): string {
  let longestBacktickRun = 0;
  for (const match of body.matchAll(/`+/g)) longestBacktickRun = Math.max(longestBacktickRun, match[0].length);
  const ticks = '`'.repeat(Math.max(3, longestBacktickRun + 1));
  return `${ticks}${info}\n${body}\n${ticks}`;
}

export function presentSystemOneResult(result: unknown): string {
  if (result === undefined || result === null) return '';
  if (typeof result === 'string') {
    // Preserve preformatted output: multi-line text would otherwise collapse
    // under Markdown. Single-line strings (e.g. a lone path) stay verbatim.
    return result.includes('\n') ? fence(result.replace(/\n$/, '')) : result;
  }
  if (typeof result === 'number' || typeof result === 'boolean' || typeof result === 'bigint') return String(result);
  // Command results (`{ output, exitCode, … }`) are presented as the command's own output.
  if (typeof result === 'object' && typeof (result as { output?: unknown }).output === 'string' && (result as { output: string }).output.trim())
    return presentSystemOneResult((result as { output: string }).output.replace(/\n$/, ''));
  try {
    const pretty = JSON.stringify(result, null, 2);
    // A structured result is data; render it as a JSON code block so its
    // indentation/newlines are preserved by the Markdown renderer.
    return pretty === undefined ? String(result) : fence(pretty, 'json');
  } catch {
    return String(result);
  }
}
