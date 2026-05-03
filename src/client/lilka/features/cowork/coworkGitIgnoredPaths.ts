import { createGitIgnoredPathMatcher, type GitIgnoreStatusEntry } from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';

type GitIgnoredStatusEntry = GitIgnoreStatusEntry;

export function createCoworkGitIgnoredPathMatcher(rootPath: string, ignoredPaths: string[], statusEntries: GitIgnoredStatusEntry[] = []) {
  return createGitIgnoredPathMatcher(rootPath, ignoredPaths, statusEntries);
}
