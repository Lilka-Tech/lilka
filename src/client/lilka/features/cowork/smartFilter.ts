import type { EnrichedFile } from './types';

export type SmartFolderKind = 'to-organize' | 'duplicates' | 'screenshots' | 'receipts';

/**
 * Match a smart-folder kind string (as returned by `coworkRouter.smartFolders`)
 * against the local vocabulary. Unknown strings are returned as-is so the
 * page can detect "no filter applied".
 */
export function normalizeSmartKind(kind: string): SmartFolderKind | null {
  const k = kind.toLowerCase();
  if (k === 'to-organize' || k === 'unorganized') return 'to-organize';
  if (k === 'duplicates' || k === 'duplicate') return 'duplicates';
  if (k === 'screenshots' || k === 'screenshot') return 'screenshots';
  if (k === 'receipts' || k === 'receipt') return 'receipts';
  return null;
}

/**
 * Heuristic list of keywords that typically appear in filenames of financial
 * documents (receipts, invoices, tickets). Used by the `Recibos` smart folder
 * filter until the backend exposes a dedicated classifier.
 */
const RECEIPT_KEYWORDS = ['recibo', 'receipt', 'fatura', 'invoice', 'nota', 'boleto', 'ticket', 'comprovante', 'pagamento'];
const RECEIPT_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'heic', 'webp']);

/** Screenshot filename patterns on macOS / Windows / common tools. */
const SCREENSHOT_PATTERNS = [/^screenshot[-_ ].*\.(png|jpg|jpeg|heic|webp)$/i, /^captura de tela.*\.(png|jpg|jpeg)$/i, /^screen[-_ ]?shot.*\.(png|jpg|jpeg)$/i];

function ext(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx < 0 ? '' : name.slice(idx + 1).toLowerCase();
}

function baseName(name: string): string {
  const idx = name.lastIndexOf('.');
  return (idx < 0 ? name : name.slice(0, idx)).toLowerCase();
}

/** Screenshot detector — filename pattern only; mimeHint isn't reliable here. */
export function isScreenshot(file: EnrichedFile): boolean {
  if (file.isDirectory) return false;
  return SCREENSHOT_PATTERNS.some((re) => re.test(file.name));
}

/** Receipt detector — fuzzy filename keyword match against common vocabulary. */
export function isReceiptCandidate(file: EnrichedFile): boolean {
  if (file.isDirectory) return false;
  if (!RECEIPT_EXTENSIONS.has(ext(file.name))) return false;
  const base = baseName(file.name);
  return RECEIPT_KEYWORDS.some((kw) => base.includes(kw));
}

/**
 * Duplicates detector — groups files by `(size, base-name-without-copy-marker)`
 * and returns the union of any group with >1 members. The heuristic matches
 * "foo.pdf" and "foo (1).pdf" / "foo copy.pdf" without needing a hash round-trip.
 */
export function findDuplicates(files: EnrichedFile[]): EnrichedFile[] {
  const groups = new Map<string, EnrichedFile[]>();
  for (const f of files) {
    if (f.isDirectory) continue;
    if (typeof f.size !== 'number') continue;
    const canon = canonicalName(f.name);
    const key = `${f.size}::${canon}`;
    const arr = groups.get(key);
    if (arr) arr.push(f);
    else groups.set(key, [f]);
  }
  const out: EnrichedFile[] = [];
  for (const arr of groups.values()) {
    if (arr.length > 1) out.push(...arr);
  }
  return out;
}

/** Strip ` (N)` and ` copy` / ` - copy` duplicate markers for grouping. */
function canonicalName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s\(\d+\)(?=\.[^.]+$|$)/, '')
    .replace(/(?:\s-)?\s*copy(?:\s*\d+)?(?=\.[^.]+$|$)/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * "Para organizar" smart folder — files for which the Scout classifier has
 * produced a suggestion. We don't have a dedicated backend endpoint, so we
 * reuse the enriched listing: any file with a non-null `classification`
 * ends up here. When the classifier is offline, the folder is empty and the
 * UI surfaces an honest empty state.
 */
export function findUnorganized(files: EnrichedFile[]): EnrichedFile[] {
  return files.filter((f) => !f.isDirectory && f.classification != null);
}

/** Apply a smart-folder kind filter to the base list. */
export function applySmartFolder(kind: SmartFolderKind, files: EnrichedFile[]): EnrichedFile[] {
  switch (kind) {
    case 'to-organize':
      return findUnorganized(files);
    case 'duplicates':
      return findDuplicates(files);
    case 'screenshots':
      return files.filter(isScreenshot);
    case 'receipts':
      return files.filter(isReceiptCandidate);
  }
}

/** Human-friendly message when a smart folder has nothing to show. */
export function smartFolderEmptyMessage(kind: SmartFolderKind): string {
  switch (kind) {
    case 'to-organize':
      return 'Nada pra organizar. O Scout não achou arquivos novos nesta pasta — TODO: endpoint dedicado quando existir.';
    case 'duplicates':
      return 'Nenhum duplicado aparente nesta pasta (heurística por nome + tamanho).';
    case 'screenshots':
      return 'Nenhum screenshot detectado por nome nesta pasta.';
    case 'receipts':
      return 'Nenhum recibo detectado por palavras-chave. TODO: classificador dedicado no backend.';
  }
}
