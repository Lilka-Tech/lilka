export function workspaceFileName(path: string): string {
  const normalized = path.replace(/\/+$/, '');
  const slash = normalized.lastIndexOf('/');
  return slash === -1 ? normalized : normalized.slice(slash + 1);
}

export function workspaceFileParentPath(path: string): string {
  const normalized = path.replace(/\/+$/, '');
  const slash = normalized.lastIndexOf('/');
  return slash <= 0 ? '' : normalized.slice(0, slash);
}

export function joinWorkspacePath(parentPath: string, name: string): string {
  const normalizedName = name.trim().replace(/^\/+/, '');
  if (!parentPath) return normalizedName;
  return `${parentPath.replace(/\/+$/, '')}/${normalizedName}`;
}

export function workspaceRelativePath(rootPath: string, absolutePath: string): string {
  const normalizedRoot = rootPath.replace(/\/+$/, '');
  if (absolutePath === normalizedRoot) return '';
  if (absolutePath.startsWith(`${normalizedRoot}/`)) return absolutePath.slice(normalizedRoot.length + 1);
  return absolutePath;
}

export function suggestedDuplicatePath(sourcePath: string, copyIndex: number): string {
  const parentPath = workspaceFileParentPath(sourcePath);
  const name = workspaceFileName(sourcePath);
  const dot = name.lastIndexOf('.');
  const hasExtension = dot > 0;
  const base = hasExtension ? name.slice(0, dot) : name;
  const extension = hasExtension ? name.slice(dot) : '';
  const suffix = copyIndex === 1 ? ' copy' : ` copy ${copyIndex}`;
  return joinWorkspacePath(parentPath, `${base}${suffix}${extension}`);
}
