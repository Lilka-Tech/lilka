import type { SystemPermissionSnapshot } from '../../../server/shared/schemas/system-permission-status';

type Preferences = {
  getMediaAccessStatus: (kind: 'screen') => string;
  isTrustedAccessibilityClient: (prompt: boolean) => boolean;
};

/** Observation only: never prompts or opens System Settings. */
export function observeSystemPermissions(platform: string, preferences: Preferences): SystemPermissionSnapshot {
  const observedAt = new Date().toISOString();
  if (platform !== 'darwin') return { observedAt, source: 'electron', capabilities: { accessibility: 'unsupported', 'screen-recording': 'unsupported' } };
  const read = (observe: () => string) => {
    try {
      const state = observe();
      return ['granted', 'denied', 'not-determined', 'restricted'].includes(state)
        ? (state as 'granted' | 'denied' | 'not-determined' | 'restricted')
        : 'unknown';
    } catch {
      return 'unknown' as const;
    }
  };
  return {
    observedAt,
    source: 'electron',
    capabilities: {
      accessibility: read(() => (preferences.isTrustedAccessibilityClient(false) ? 'granted' : 'denied')),
      'screen-recording': read(() => preferences.getMediaAccessStatus('screen')),
    },
  };
}
