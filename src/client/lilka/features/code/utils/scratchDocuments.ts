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
