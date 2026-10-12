/** Opens the OS folder picker (Electron). Returns null when unavailable or cancelled. */
export async function pickNativeFolder(defaultPath?: string): Promise<string | null> {
  const api = window.electronAPI;
  if (!api?.isElectron || typeof api.selectFolder !== 'function') {
    return null;
  }
  const trimmed = defaultPath?.trim();
  return api.selectFolder(trimmed || undefined);
}
