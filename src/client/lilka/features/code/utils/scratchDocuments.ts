const SCRATCH_PATH_PREFIX = '__lilka-scratch__/';

export interface ScratchDocument {
  id: string;
  title: string;
  content: string;
  language: string;
}

const scratchDocuments = new Map<string, ScratchDocument>();

export function isScratchDocumentPath(path: string): boolean {
  return path.startsWith(SCRATCH_PATH_PREFIX);
}

export function scratchDocumentPath(id: string): string {
  return `${SCRATCH_PATH_PREFIX}${id}`;
}

export function registerScratchDocument(doc: ScratchDocument): string {
  scratchDocuments.set(doc.id, doc);
  return scratchDocumentPath(doc.id);
}

export function getScratchDocument(path: string): ScratchDocument | null {
  if (!isScratchDocumentPath(path)) return null;
  const id = path.slice(SCRATCH_PATH_PREFIX.length);
  return scratchDocuments.get(id) ?? null;
}

export function getScratchDocumentLabel(path: string): string | null {
  return getScratchDocument(path)?.title ?? null;
}

/** Resolve an explicit relative Save As target. The server still validates real paths. */
export function scratchSavePath(root: string, name: string): string {
  const parts = name.trim().replace(/\\/g, '/').split('/');
  if (
    !root ||
    !name.trim() ||
    /^(?:[A-Za-z]:|[/\\])/.test(name.trim()) ||
    parts.some((part) => !part || part === '.' || part === '..' || [...part].some((char) => char.charCodeAt(0) < 32))
  ) {
    throw new Error('Choose a relative file path inside the active workspace.');
  }
  return `${root.replace(/[/\\]+$/, '')}/${parts.join('/')}`;
}

export function updateScratchDocument(path: string, content: string): void {
  const doc = getScratchDocument(path);
  if (doc) doc.content = content;
}
