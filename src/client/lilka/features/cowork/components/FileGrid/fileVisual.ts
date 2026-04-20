/**
 * fileVisual — extension/mimeHint → visual kind mapping used by `FileTile`.
 *
 * The backend `classification.kind` is optional and may be null when SCOUT env
 * vars aren't configured (the classifier falls back to a pass-through). So we
 * derive the tile colour/label locally from `mimeHint` first, then filename
 * extension, independently from the LLM classifier. Only the "→ suggested"
 * hint text relies on `classification.suggested`.
 *
 * Mirrors the mock palette in `cowork-mode.jsx:184-193`.
 */

export type FileVisualKind = 'pdf' | 'doc' | 'sheet' | 'img' | 'video' | 'archive' | 'code' | 'design' | 'folder' | 'other';

export interface FileVisual {
  kind: FileVisualKind;
  bg: string;
  ext: string;
}

// Palette — color per kind follows a simple rule documented by the helper
// `getFileColor` below.
// Spreadsheets=green, PDFs=red, images=orange, archives=purple,
// editable docs (incl. markdown)=blue, code/data=yellow, folders=blue-grey,
// everything else=neutral grey.
const VISUAL_TABLE: Record<FileVisualKind, { bg: string; ext: string }> = {
  pdf: { bg: 'oklch(0.58 0.2 25)', ext: 'PDF' },
  doc: { bg: 'oklch(0.58 0.16 255)', ext: 'DOC' },
  sheet: { bg: 'oklch(0.58 0.14 150)', ext: 'XLS' },
  img: { bg: 'oklch(0.65 0.17 55)', ext: 'IMG' },
  video: { bg: 'oklch(0.65 0.17 55)', ext: 'MP4' },
  archive: { bg: 'oklch(0.55 0.17 300)', ext: 'ZIP' },
  code: { bg: 'oklch(0.78 0.14 90)', ext: 'COD' },
  design: { bg: 'oklch(0.5 0.02 300)', ext: 'SKT' },
  folder: { bg: 'oklch(0.58 0.06 260)', ext: 'DIR' },
  other: { bg: 'oklch(0.5 0.02 300)', ext: 'FILE' },
};

const EXT_TO_KIND: Record<string, FileVisualKind> = {
  // documentos PDF (vermelho)
  pdf: 'pdf',
  // documentos editáveis (azul) — inclui markdown por ser texto editável
  doc: 'doc',
  docx: 'doc',
  rtf: 'doc',
  txt: 'doc',
  odt: 'doc',
  pages: 'doc',
  md: 'doc',
  mdx: 'doc',
  markdown: 'doc',
  // planilhas (verde)
  xls: 'sheet',
  xlsx: 'sheet',
  csv: 'sheet',
  numbers: 'sheet',
  ods: 'sheet',
  // imagens (laranja)
  png: 'img',
  jpg: 'img',
  jpeg: 'img',
  gif: 'img',
  webp: 'img',
  heic: 'img',
  svg: 'img',
  bmp: 'img',
  // vídeo/áudio (laranja também, mantém label MP4)
  mp4: 'video',
  mov: 'video',
  avi: 'video',
  mkv: 'video',
  webm: 'video',
  // compactados (roxo)
  zip: 'archive',
  tar: 'archive',
  gz: 'archive',
  tgz: 'archive',
  rar: 'archive',
  '7z': 'archive',
  dmg: 'archive',
  iso: 'archive',
  // código/dados (amarelo)
  json: 'code',
  yaml: 'code',
  yml: 'code',
  xml: 'code',
  ts: 'code',
  tsx: 'code',
  js: 'code',
  jsx: 'code',
  py: 'code',
  go: 'code',
  rs: 'code',
  html: 'code',
  css: 'code',
  // design (cinza, mantém comportamento anterior)
  sketch: 'design',
  fig: 'design',
  ai: 'design',
  psd: 'design',
  xd: 'design',
};

function kindFromMimeHint(mime: string | undefined): FileVisualKind | null {
  if (!mime) return null;
  const m = mime.toLowerCase();
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('image/')) return 'img';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'video';
  if (m.includes('zip') || m.includes('compressed') || m.includes('archive') || m.includes('gzip') || m.includes('tar')) return 'archive';
  if (m.includes('spreadsheet') || m.includes('excel') || m === 'text/csv') return 'sheet';
  if (m.includes('msword') || m.includes('wordprocessingml') || m === 'application/rtf') return 'doc';
  if (m === 'text/markdown') return 'doc';
  if (m === 'application/json' || m === 'application/xml' || m === 'text/xml' || m === 'text/yaml' || m === 'application/x-yaml') return 'code';
  if (m === 'text/html' || m === 'text/css' || m === 'application/javascript' || m === 'text/javascript' || m === 'application/typescript') return 'code';
  return null;
}

function kindFromFilename(name: string): FileVisualKind {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return 'other';
  // Compound extensions (e.g. `.tar.gz`) — honour the final token only; the
  // lookup already covers both `.tar` and `.gz` → archive.
  const ext = name.slice(idx + 1).toLowerCase();
  return EXT_TO_KIND[ext] ?? 'other';
}

export function resolveFileVisual(file: { name: string; isDirectory: boolean; mimeHint?: string }): FileVisual {
  if (file.isDirectory) return { kind: 'folder', ...VISUAL_TABLE.folder };
  const kind = kindFromMimeHint(file.mimeHint) ?? kindFromFilename(file.name);
  return { kind, ...VISUAL_TABLE[kind] };
}

/**
 * getFileColor — color-only variant of {@link resolveFileVisual}, derived
 * purely from a file extension. Kept as a separate helper so callers that
 * only care about colour (legends, chips, swatches) don't need to build a
 * full `{ name, isDirectory, mimeHint }` shape.
 */
export function getFileColor(ext: string): string {
  const kind = EXT_TO_KIND[ext.toLowerCase().replace(/^\./, '')] ?? 'other';
  return VISUAL_TABLE[kind].bg;
}

/** Human-readable size (e.g. 84 KB, 3.4 MB). Mirrors the mock rendering. */
export function formatSize(size: number | undefined): string {
  if (typeof size !== 'number' || size < 0) return '—';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** Human-readable relative date label used by `groupFilesByDate`. */
export function formatRelativeDate(mtime: string | undefined): string {
  if (!mtime) return '—';
  const t = new Date(mtime).getTime();
  if (Number.isNaN(t)) return '—';
  const diffMs = Date.now() - t;
  const dayMs = 24 * 60 * 60 * 1000;
  const days = Math.floor(diffMs / dayMs);
  if (days < 1) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < 7) return `${days} dias`;
  if (days < 30) return `${Math.floor(days / 7)} sem`;
  return new Date(mtime).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}
