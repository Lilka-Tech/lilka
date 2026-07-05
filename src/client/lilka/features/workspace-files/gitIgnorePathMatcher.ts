export type GitIgnoreStatusEntry = {
  path: string;
  ignored: boolean;
};

type GitIgnorePattern = {
  pattern: string;
  negated: boolean;
  directoryOnly: boolean;
  rootAnchored: boolean;
  hasSlash: boolean;
};

export function normalizeGitIgnorePath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

export function toGitIgnoreRelativePath(rootPath: string, absolutePath: string): string {
  const normalizedRoot = normalizeGitIgnorePath(rootPath);
  const normalizedPath = normalizeGitIgnorePath(absolutePath);
  if (normalizedPath === normalizedRoot) return '';
  if (normalizedRoot && normalizedPath.startsWith(`${normalizedRoot}/`)) return normalizedPath.slice(normalizedRoot.length + 1);
  return normalizedPath;
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

function globToRegexSource(pattern: string): string {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    const next = pattern[index + 1];
    const afterNext = pattern[index + 2];

    if (char === '*' && next === '*' && afterNext === '/') {
      source += '(?:.*/)?';
      index += 2;
      continue;
    }

    if (char === '*' && next === '*') {
      source += '.*';
      index += 1;
      continue;
    }

    if (char === '*') {
      source += '[^/]*';
      continue;
    }

    if (char === '?') {
      source += '[^/]';
      continue;
    }

    source += escapeRegexLiteral(char);
  }
  return source;
}

function matchesGlob(value: string, pattern: string): boolean {
  return new RegExp(`^${globToRegexSource(pattern)}$`).test(value);
}

function basename(path: string): string {
  const normalizedPath = normalizeGitIgnorePath(path);
  const lastSlash = normalizedPath.lastIndexOf('/');
  return lastSlash === -1 ? normalizedPath : normalizedPath.slice(lastSlash + 1);
}

function pathSegments(path: string): string[] {
  return normalizeGitIgnorePath(path).split('/').filter(Boolean);
}

function parseGitIgnorePattern(rawPattern: string): GitIgnorePattern | null {
  let pattern = rawPattern.trim();
  if (!pattern || pattern.startsWith('#')) return null;
  if (pattern.startsWith('\\#') || pattern.startsWith('\\!')) pattern = pattern.slice(1);

  let negated = false;
  if (pattern.startsWith('!')) {
    negated = true;
    pattern = pattern.slice(1).trim();
  }

  const rootAnchored = pattern.startsWith('/');
  pattern = pattern.replace(/^\/+/, '');
  const directoryOnly = pattern.endsWith('/');
  pattern = normalizeGitIgnorePath(pattern);
  if (!pattern) return null;

  return {
    pattern,
    negated,
    directoryOnly,
    rootAnchored,
    hasSlash: pattern.includes('/'),
  };
}

function matchesDirectoryPattern(relativePath: string, pattern: GitIgnorePattern): boolean {
  if (!pattern.hasSlash && !pattern.rootAnchored) return pathSegments(relativePath).some((segment) => matchesGlob(segment, pattern.pattern));
  return relativePath === pattern.pattern || relativePath.startsWith(`${pattern.pattern}/`) || matchesGlob(relativePath, pattern.pattern);
}

function matchesFilePattern(relativePath: string, pattern: GitIgnorePattern): boolean {
  if (pattern.pattern.endsWith('/**')) {
    const parentPattern = pattern.pattern.slice(0, -3).replace(/\/+$/, '');
    return matchesGlob(relativePath, parentPattern) || matchesGlob(relativePath, `${parentPattern}/**`) || matchesGlob(relativePath, pattern.pattern);
  }

  if (!pattern.hasSlash && !pattern.rootAnchored) return matchesGlob(basename(relativePath), pattern.pattern);
  return matchesGlob(relativePath, pattern.pattern);
}

function matchesGitIgnorePattern(relativePath: string, pattern: GitIgnorePattern): boolean {
  if (pattern.directoryOnly) return matchesDirectoryPattern(relativePath, pattern);
  return matchesFilePattern(relativePath, pattern);
}

export function matchesGitIgnorePatterns(path: string, patterns: string[]): boolean {
  const relativePath = normalizeGitIgnorePath(path);
  if (!relativePath) return false;

  let ignored = false;
  for (const rawPattern of patterns) {
    const pattern = parseGitIgnorePattern(rawPattern);
    if (!pattern || !matchesGitIgnorePattern(relativePath, pattern)) continue;
    ignored = !pattern.negated;
  }
  return ignored;
}

export function isPathIgnoredByGitPaths(relativePath: string, ignoredPaths: Iterable<string>): boolean {
  const normalizedPath = normalizeGitIgnorePath(relativePath);
  const ignoredPathSet = ignoredPaths instanceof Set ? ignoredPaths : new Set(Array.from(ignoredPaths, normalizeGitIgnorePath));

  if (!normalizedPath) {
    return ignoredPathSet.has('');
  }

  let current = normalizedPath;
  while (true) {
    if (ignoredPathSet.has(current) || ignoredPathSet.has(`${current}/`)) return true;
    const slash = current.lastIndexOf('/');
    if (slash === -1) break;
    current = current.slice(0, slash);
  }

  return false;
}

export function createGitIgnoredPathMatcher(rootPath: string, ignoredPaths: string[], statusEntries: GitIgnoreStatusEntry[] = []) {
  const ignoredPathSet = new Set([
    ...ignoredPaths.map(normalizeGitIgnorePath),
    ...statusEntries.filter((entry) => entry.ignored).map((entry) => normalizeGitIgnorePath(entry.path)),
  ]);

  return (absolutePath: string): boolean => isPathIgnoredByGitPaths(toGitIgnoreRelativePath(rootPath, absolutePath), ignoredPathSet);
}
