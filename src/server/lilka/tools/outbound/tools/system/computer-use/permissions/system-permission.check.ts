import type { ComputerUsePlatform } from '../platform';

/**
 * System-level permission guidance for Computer Use.
 *
 * On macOS the agent needs Screen Recording (to see apps) and Accessibility (to
 * click/type). These are granted in System Settings > Privacy & Security and
 * can't be toggled programmatically. On Windows there is no equivalent gate, but
 * the target app must be visible on the active desktop (foreground use).
 *
 * The definitive Accessibility status lives in the Electron process
 * (systemPreferences.isTrustedAccessibilityClient); this server-side helper
 * produces the human-facing requirements and setup guidance so a tool can
 * degrade with a clear message instead of failing silently.
 */
export type SystemPermissionRequirement = {
  key: 'screen-recording' | 'accessibility' | 'foreground-visibility';
  label: string;
  guidance: string;
};

export function systemPermissionRequirements(platform: ComputerUsePlatform): SystemPermissionRequirement[] {
  if (platform === 'macos') {
    return [
      {
        key: 'screen-recording',
        label: 'Screen Recording',
        guidance: 'Grant Lilka Screen Recording in System Settings > Privacy & Security > Screen Recording so the agent can see app content.',
      },
      {
        key: 'accessibility',
        label: 'Accessibility',
        guidance:
          'Grant Lilka Accessibility in System Settings > Privacy & Security > Accessibility so the agent can click, type, and read the accessibility tree.',
      },
    ];
  }
  if (platform === 'windows') {
    return [
      {
        key: 'foreground-visibility',
        label: 'Foreground visibility',
        guidance: 'On Windows, Computer Use runs on the active desktop. Keep the target app visible in the foreground while the task runs.',
      },
    ];
  }
  return [];
}
