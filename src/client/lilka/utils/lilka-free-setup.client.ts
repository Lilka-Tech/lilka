/** Client snapshot of {@link FreeSetupDescription} fields used for UI gating. */
export type LilkaFreeSetupSnapshot = {
  apiKeys: ReadonlyArray<{ configured: boolean }>;
};

const LILKA_FREE_SETUP_DONE_KEY = 'lilka:free-setup-done';

/** True when at least one curated remote HTTP free provider is ready to serve Lilka Free. */
export function isLilkaFreeConfigured(setup?: LilkaFreeSetupSnapshot | null): boolean {
  if (!setup) return false;
  return setup.apiKeys.some((step) => step.configured);
}

/** Reads whether the user marked Lilka Free provider setup as complete to reduce inline noise. */
export function readLilkaFreeSetupDone(): boolean {
  try {
    return localStorage.getItem(LILKA_FREE_SETUP_DONE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Persists whether the user marked Lilka Free provider setup as complete. */
export function writeLilkaFreeSetupDone(done: boolean): void {
  try {
    if (done) localStorage.setItem(LILKA_FREE_SETUP_DONE_KEY, 'true');
    else localStorage.removeItem(LILKA_FREE_SETUP_DONE_KEY);
  } catch {
    /* storage unavailable in restricted contexts */
  }
}
