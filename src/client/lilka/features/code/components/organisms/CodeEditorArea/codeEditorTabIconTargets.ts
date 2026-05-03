import type { FileSystemIconTarget } from '@/client/lilka/features/appearance/hooks';

export interface CodeEditorTabIconFile {
  path: string;
  language?: string;
}

function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function toRelativeProjectPath(projectRoot: string, filePath: string): string {
  const normalizedRoot = projectRoot.replace(/\/+$/, '');
  if (normalizedRoot && filePath.startsWith(`${normalizedRoot}/`)) return filePath.slice(normalizedRoot.length + 1);
  return filePath;
}

export function createCodeEditorTabIconTargets(openFiles: CodeEditorTabIconFile[], projectRoot: string): FileSystemIconTarget[] {
  return openFiles.map((tab) => ({
    key: tab.path,
    name: basename(tab.path),
    isDirectory: false,
    path: toRelativeProjectPath(projectRoot, tab.path),
    languageId: tab.language,
  }));
}
