/**
 * Explicit, testable classification of a filename into a coarse file-type category.
 *
 * View-modes filter the rendered file tree by these categories (VIEW-01). The mapping
 * is rule-based and pure so every rendering surface shares a single source of truth
 * (design: FileTypeClassifier). Unknown or extension-less names fall back to `other`
 * so the tree never fails to render (VIEW-12).
 */
export type FileTypeCategory = 'markdown' | 'image' | 'video' | 'office' | 'code' | 'other';

export const FILE_TYPE_CATEGORIES: readonly FileTypeCategory[] = ['markdown', 'image', 'video', 'office', 'code', 'other'] as const;

/**
 * View presets aligned with the onboarding profiles (spec: Presets de perfil).
 * `ide` shows all types, `doc` shows only markdown, `finder` shows an enxuto set.
 */
export type FileViewPreset = 'ide' | 'finder' | 'doc';

export const FILE_VIEW_PRESETS: readonly FileViewPreset[] = ['ide', 'finder', 'doc'] as const;

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx', 'mdc']);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tiff', 'tif', 'avif', 'heic']);

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'flv', 'm4v', 'mpeg', 'mpg']);

const OFFICE_EXTENSIONS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'pdf', 'rtf', 'csv']);

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'json',
  'html',
  'css',
  'scss',
  'sass',
  'less',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'c',
  'h',
  'cpp',
  'hpp',
  'cc',
  'cs',
  'php',
  'swift',
  'sh',
  'bash',
  'zsh',
  'yml',
  'yaml',
  'toml',
  'xml',
  'sql',
  'vue',
  'svelte',
  'dart',
  'lua',
  'r',
  'scala',
  'clj',
]);

/**
 * Returns the lowercase extension (without the dot) for a filename, or `null` when the
 * name has no usable extension. A leading dot (dotfiles like `.env`) is not an extension,
 * and a trailing dot yields no extension.
 */
export function fileExtension(name: string): string | null {
  const base = name.trim();
  if (!base) return null;
  const lastDot = base.lastIndexOf('.');
  if (lastDot <= 0) return null; // no dot, or leading-dot dotfile
  const ext = base.slice(lastDot + 1).toLowerCase();
  return ext ? ext : null;
}

/** Maps a filename to its {@link FileTypeCategory} by explicit extension rule. */
export function classify(name: string): FileTypeCategory {
  const ext = fileExtension(name);
  if (!ext) return 'other';
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (OFFICE_EXTENSIONS.has(ext)) return 'office';
  if (CODE_EXTENSIONS.has(ext)) return 'code';
  return 'other';
}
