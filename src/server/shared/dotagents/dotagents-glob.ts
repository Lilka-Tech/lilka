/** Minimal glob matcher used by DotAgents domain routing (no embedding, no shell). */
export function dotAgentsGlobToRegExp(pattern: string): RegExp {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        source += '.*';
        index += 1;
        if (pattern[index + 1] === '/') index += 1;
      } else {
        source += '[^/]*';
      }
      continue;
    }
    if (char === '?') {
      source += '[^/]';
      continue;
    }
    if (char === '{') {
      const closing = pattern.indexOf('}', index);
      if (closing > index) {
        const alternatives = pattern
          .slice(index + 1, closing)
          .split(',')
          .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        source += `(?:${alternatives.join('|')})`;
        index = closing;
        continue;
      }
    }
    source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

export function matchesDotAgentsGlob(pattern: string, candidate: string): boolean {
  const normalizedCandidate = candidate.replaceAll('\\', '/').replace(/^\.\//, '');
  if (dotAgentsGlobToRegExp(pattern).test(normalizedCandidate)) return true;
  // A pattern without a slash also matches any basename, e.g. `*.ts`.
  if (!pattern.includes('/')) {
    const basename = normalizedCandidate.split('/').at(-1) ?? normalizedCandidate;
    return dotAgentsGlobToRegExp(pattern).test(basename);
  }
  // `src/**` should also match `src` itself.
  if (pattern.endsWith('/**')) {
    const prefix = pattern.slice(0, -3);
    return dotAgentsGlobToRegExp(prefix).test(normalizedCandidate);
  }
  return false;
}

/** Normalizes the `globs` frontmatter field, which may be a string or a list. */
export function normalizeGlobList(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim());
}
