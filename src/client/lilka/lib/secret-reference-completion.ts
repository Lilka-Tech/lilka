export type SecretReferenceCompletionMode = 'env' | 'tool';

export type SecretReferenceCompletionTrigger = {
  mode: SecretReferenceCompletionMode;
  query: string;
  /** Index of `$` opening the secret reference being edited. */
  startIndex: number;
};

/** Detect `${NAME}` or `${{secrets.NAME}}` being typed at the cursor. */
export function detectSecretReferenceCompletion(textBeforeCursor: string): SecretReferenceCompletionTrigger | null {
  const toolMatch = textBeforeCursor.match(/\$\{\{secrets\.([^}]*)$/);
  if (toolMatch) {
    return { mode: 'tool', query: toolMatch[1] ?? '', startIndex: textBeforeCursor.length - toolMatch[0].length };
  }
  const envMatch = textBeforeCursor.match(/\$\{(?!\{)([^}]*)$/);
  if (envMatch) {
    return { mode: 'env', query: envMatch[1] ?? '', startIndex: textBeforeCursor.length - envMatch[0].length };
  }
  return null;
}

export function filterSecretNameSuggestions(names: string[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  if (!needle) return sorted;
  return sorted.filter((name) => name.toLowerCase().includes(needle));
}

export function applySecretReferenceCompletion(
  value: string,
  cursor: number,
  trigger: SecretReferenceCompletionTrigger,
  name: string,
): { value: string; cursor: number } {
  const insertion = trigger.mode === 'tool' ? '${{secrets.' + name + '}}' : '${' + name + '}';
  let end = cursor;
  if (trigger.mode === 'tool') {
    if (value.slice(end, end + 2) === '}}') end += 2;
    else if (value[end] === '}') end += 1;
  } else if (value[end] === '}') {
    end += 1;
  }
  const nextValue = `${value.slice(0, trigger.startIndex)}${insertion}${value.slice(end)}`;
  return { value: nextValue, cursor: trigger.startIndex + insertion.length };
}
