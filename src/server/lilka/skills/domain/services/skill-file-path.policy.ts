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
    if (isSystemFilePath(relativePath)) {
      throw new Error('Arquivos do sistema operacional não fazem parte de uma skill');
    }
  },
  filterSkillFiles<T extends { path: string }>(files: T[]): T[] {
    return files.filter((file) => !isSystemFilePath(file.path));
  },
};
