export function isSafeHarnessTarEntry(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized === '.' || normalized === '..') return false;
  if (normalized.startsWith('../') || normalized.includes('/../') || normalized.endsWith('/..')) return false;
  return true;
}
