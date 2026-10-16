/** Keep the original directory hierarchy so relative language-service imports resolve. */
export function monacoPublicFilePath(path: string): string {
  const expanded = path.startsWith('~/') ? path.slice(1) : path;
  return expanded.startsWith('/') ? expanded : `/${expanded}`;
}

/** Monaco owns a global model registry, while editor instances own their buffers. */
export function monacoModelPath(path: string, editorId: string): string {
  return `/__lilka_editors__/${encodeURIComponent(editorId)}${monacoPublicFilePath(path)}`;
}

export function originalModelPath<T>(models: ReadonlyMap<string, T>, selected: T): string | undefined {
  for (const [path, model] of models) if (model === selected) return path;
  return undefined;
}
