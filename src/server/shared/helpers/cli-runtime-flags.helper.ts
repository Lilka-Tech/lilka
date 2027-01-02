/**
 * Shared runtime flag accessors for headless CLI and container benchmark modes.
 * Kept in a shared helper so domain services avoid direct `process.env` reads.
 */
export function isLilkaHeadless(): boolean {
  return process.env.LILKA_HEADLESS === 'true';
}

export function isDefaultHooksDisabled(): boolean {
  return process.env.LILKA_DISABLE_DEFAULT_HOOKS === 'true';
}

export function allowAnyCliWorkspace(): boolean {
  return process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE === 'true';
}
