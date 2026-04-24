export function stripInlineReasoningTags(text: string): string {
  let output = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');

  const lower = output.toLowerCase();
  const closingIndex = lower.lastIndexOf('</think>');
  if (closingIndex !== -1) {
    output = output.slice(closingIndex + '</think>'.length);
  }

  output = output.replace(/<think\b[^>]*>[\s\S]*$/gi, '');
  return output.replace(/^\s+/, '');
}
