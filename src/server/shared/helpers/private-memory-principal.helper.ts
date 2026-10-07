type LocalUserSettingsIdentity = {
  id: string;
  activeAccountId?: string | null;
};

/**
 * Resolves the owner of private user memory on the desktop.
 *
 * A signed-in account gets its own partition. When the desktop is used
 * offline, the local settings row is the stable, installation-local user
 * identity. This keeps user memory private without making cloud sign-in a
 * prerequisite for local use.
 */
export function resolvePrivateMemoryPrincipal(settings: LocalUserSettingsIdentity): string {
  return settings.activeAccountId ?? settings.id;
}
