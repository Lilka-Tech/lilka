export const LILKA_MANAGED_BRANCH_PREFIX = 'lilka/';

/** Branches created for Lilka worktrees (conversations, tasks, composite workspaces). */
export function isUserFacingGitBranch(branch: string): boolean {
  return branch.length > 0 && !branch.startsWith(LILKA_MANAGED_BRANCH_PREFIX);
}

/** Parses `git for-each-ref --format=%(refname)` output for branch pickers. */
export function parseGitRepositoryBranchListing(stdout: string): string[] {
  const locals = new Set<string>();
  const remotes = new Set<string>();
  for (const line of stdout.split('\n')) {
    const ref = line.trim();
    if (!ref) continue;
    if (ref.startsWith('refs/heads/')) {
      locals.add(ref.slice('refs/heads/'.length));
      continue;
    }
    if (!ref.startsWith('refs/remotes/')) continue;
    const remoteRef = ref.slice('refs/remotes/'.length);
    if (!remoteRef || remoteRef.endsWith('/HEAD')) continue;
    remotes.add(remoteRef);
  }
  const names = new Set(locals);
  for (const remote of remotes) {
    const slash = remote.indexOf('/');
    const short = slash >= 0 ? remote.slice(slash + 1) : remote;
    if (!short) continue;
    if (!locals.has(short)) names.add(remote);
  }
  return [...names].sort((left, right) => left.localeCompare(right));
}

/**
 * Sanitizes an arbitrary user-provided string into a value that satisfies
 * `git check-ref-format` for a branch name (and is safe as a `git worktree add
 * -b` argument). Shared by the client (inline validation/suggestion) and the
 * server (defense in depth). Returns an empty string when nothing usable
 * remains, so callers can fall back to an auto-generated name.
 *
 * Rules enforced (subset of git check-ref-format relevant to a single branch):
 * - no ASCII control chars, spaces, or any of `~^:?*[\` and `..`
 * - no leading/trailing `/`, no `//`, no leading/trailing `.`
 * - no path segment may start with `.` or end with `.lock`
 * - the reserved names `@`/`HEAD` and any leading `-` (option-injection) are rejected
 */
export function sanitizeGitBranchName(input: string): string {
  if (!input) return '';
  const forbidden = new Set(['~', '^', ':', '?', '*', '[', '\\']);
  let value = Array.from(input.trim())
    // Replace control characters, whitespace, and git-forbidden characters with a hyphen.
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      if (code <= 0x1f || code === 0x7f) return '-';
      if (/\s/.test(char)) return '-';
      if (forbidden.has(char)) return '-';
      return char;
    })
    .join('')
    // `..` and `@{` are forbidden sequences.
    .replace(/\.\.+/g, '-')
    .replace(/@\{/g, '-');

  // Collapse repeated separators.
  value = value.replace(/-{2,}/g, '-').replace(/\/{2,}/g, '/');
  // Trim separators at the edges (leading `-` would also be read as a git option).
  value = value.replace(/^[/.-]+/, '').replace(/[/.-]+$/, '');
  // Per-segment rules: a segment may not start with `.` nor end with `.lock`,
  // and empty segments (from collapsed separators) are dropped.
  value = value
    .split('/')
    .map((segment) =>
      segment
        .replace(/^\.+/, '')
        .replace(/(?:\.lock)+$/i, '')
        .replace(/^-+/, ''),
    )
    .filter(Boolean)
    .join('/');
  // Reserved refs that pass check-ref-format but break `git worktree add -b`.
  if (value === '@' || value === 'HEAD') return '';
  return value;
}

/**
 * Derives a branch-name suggestion from a conversation/task title by
 * slugifying it (lowercase, ASCII, hyphen-separated) and clamping length.
 * Returns an empty string when the title yields nothing usable.
 */
export function suggestBranchNameFromTitle(title: string, maxLength = 40): string {
  if (!title) return '';
  const slug = title
    .normalize('NFKD')
    // Drop combining diacritics so "corrigir bug" style titles stay ASCII.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  const clamped = slug.slice(0, maxLength).replace(/-+$/g, '');
  return sanitizeGitBranchName(clamped);
}
