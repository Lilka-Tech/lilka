export function resolveReviewFilePath(rootPath: string, relativePath: string): string | null {
  if (!rootPath || !relativePath || relativePath.startsWith('/') || relativePath.startsWith('\\')) return null;
  const segments = relativePath.replace(/\\/g, '/').split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  return `${rootPath.replace(/[\\/]+$/u, '')}/${segments.join('/')}`;
}
