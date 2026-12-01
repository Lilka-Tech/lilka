export interface GuestProtection {
  revision?: number;
  ready: boolean;
  dirty: boolean;
  audible: boolean;
  downloads: number;
}
export function guestProtectionReason(state: GuestProtection | undefined): string | null {
  if (!state?.ready) return 'loading-or-unknown';
  if (state.downloads > 0) return 'download';
  if (state.dirty) return 'unsaved-form';
  if (state.audible) return 'audio';
  return null;
}
/** Oldest eligible clean guests leave; protected exceptions remain explicit. */
export function residentGuestIds(
  previous: string[],
  active: string | null,
  valid: Set<string>,
  protection: ReadonlyMap<string, GuestProtection>,
  cleanLimit = 3,
): string[] {
  const ordered = previous.filter((id) => valid.has(id) && id !== active);
  if (active && valid.has(active)) ordered.push(active);
  let clean = ordered.filter((id) => !guestProtectionReason(protection.get(id))).length;
  return ordered.filter((id) => {
    if (id === active || guestProtectionReason(protection.get(id)) || clean <= cleanLimit) return true;
    clean--;
    return false;
  });
}
