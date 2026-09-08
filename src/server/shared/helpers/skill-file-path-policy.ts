import path from 'node:path';

const SYSTEM_FILE_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', 'ehthumbs.db']);
const SYSTEM_DIRECTORY_NAMES = new Set(['__macosx', '.spotlight-v100', '.trashes', '.fseventsd', '$recycle.bin']);

function toSegments(relativePath: string): string[] {
  return relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
}

function isSystemFilePath(relativePath: string): boolean {
  const segments = toSegments(relativePath);
  return segments.some((segment) => {
    const lower = segment.toLowerCase();
    return SYSTEM_FILE_NAMES.has(lower) || SYSTEM_DIRECTORY_NAMES.has(lower) || segment.startsWith('._') || segment === 'Icon\r';
  });
}

export const SkillFilePathPolicy = {
  isSystemFilePath,
  assertSkillFilePath(relativePath: string): void {
    const normalized = relativePath.replace(/\\/g, '/').trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (!normalized || toSegments(normalized).every((segment) => segment === '.') || normalized.endsWith('/') || /[\x00-\x1f]/.test(relativePath)) {
      throw new Error('File path cannot be empty');
    }
    if (path.isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized)) {
      throw new Error('File path must be relative');
    }
    if (toSegments(normalized).includes('..')) {
      throw new Error('File path cannot contain ".."');
    }
    if (isSystemFilePath(relativePath)) {
      throw new Error('Arquivos do sistema operacional não fazem parte de uma skill');
    }
  },
  filterSkillFiles<T extends { path: string }>(files: T[]): T[] {
    return files.filter((file) => !isSystemFilePath(file.path));
  },
};
