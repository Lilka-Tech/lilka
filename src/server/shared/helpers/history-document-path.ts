import { realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Resolve only a native document URL, never a title, browser URL or model
 * argument. Callers must verify the native window identity before and after
 * collecting this value. The server must revalidate before project attribution.
 * This reads metadata only; document contents are never opened. */
export async function resolveHistoryDocumentPath(documentUrl: string): Promise<string | null> {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
  if (!documentUrl || documentUrl.length > 8192 || /[\u0000-\u001f\u007f]/.test(documentUrl)) return null;
  let path: string;
  try {
    const url = new URL(documentUrl);
    // No remote shares, authority credentials, fragments or query interpretation.
    if (url.protocol !== 'file:' || url.host || url.username || url.password || url.search || url.hash) return null;
    path = fileURLToPath(url);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (!isAbsolute(path) || /[\u0000-\u001f\u007f]/.test(path)) return null;
    const canonical = await realpath(path);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (!isAbsolute(canonical) || /[\u0000-\u001f\u007f]/.test(canonical)) return null;
    if (!(await stat(canonical)).isFile()) return null;
    return canonical;
  } catch {
    return null;
  }
}

/** A capture-supplied canonical path is evidence, not permission. Reject a
 * replaced symlink or noncanonical spelling instead of silently changing its
 * meaning (and therefore the immutable event hash) during ingestion. */
export async function isCurrentHistoryDocumentPath(path: string): Promise<boolean> {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
  if (!isAbsolute(path) || path.length > 8192 || /[\u0000-\u001f\u007f]/.test(path)) return false;
  try {
    return (await realpath(path)) === path && (await stat(path)).isFile();
  } catch {
    return false;
  }
}
