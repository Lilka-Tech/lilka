export function stripInlineReasoningTags(text: string): string {
  // Remove complete <think>...</think> blocks (and trailing newline)
  let result = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>\s*/gi, '');
  // Remove stray closing </think> and everything before it (malformed)
  result = result.replace(/^[\s\S]*?<\/think>\s*/i, '');
  // Remove trailing unclosed <think> tag (streaming partial)
  result = result.replace(/<think\b[^>]*>[\s\S]*$/i, '');
  return result;
}
