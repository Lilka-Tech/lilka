/**
 * Extracts the string content from a `filesystemRouter.readFile` response,
 * which may be a raw string or an entity with `stringContent`/`content`.
 */
export function filesystemContent(snapshot: unknown): string {
  if (typeof snapshot === 'string') return snapshot;
  if (!snapshot || typeof snapshot !== 'object') return '';
  const value = snapshot as { content?: unknown; stringContent?: unknown };
  if (typeof value.stringContent === 'string') return value.stringContent;
  return typeof value.content === 'string' ? value.content : '';
}
