/** Browser-safe validation shared by structured candidate schemas and native storage. */
export function nativeMemoryPathProblem(path: string): string | null {
  if (path.length > 1024) return 'Memory path is too long';
  if (path !== 'memory.md' && (!path.includes('/') || !path.endsWith('.md'))) return 'Other memories must be Markdown documents in subfolders';
  if (
    /^[A-Za-z]:/.test(path) ||
    [...path].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    path.includes('\\') ||
    path.split('/').some((part) => !part || part === '.' || part === '..' || part.startsWith('.'))
  )
    return 'Unsafe memory path';
  return null;
}
