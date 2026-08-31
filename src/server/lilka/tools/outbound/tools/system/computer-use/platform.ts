/**
 * Runtime platform detection for the Computer Use harness.
 *
 * The Computer Use tools need distinct perception (screenshot / accessibility
 * tree) and input (mouse / keyboard) implementations per OS. macOS uses the
 * native `screencapture` binary and AXUIElement (via AppleScript today); Windows
 * uses UI Automation and Electron's `desktopCapturer`. Input is unified through
 * `@jitsi/robotjs`, which is cross-platform.
 *
 * Selection is a plain function (not a constant) so tests can stub `process.platform`
 * and exercise each branch regardless of the host that runs the suite.
 */
export type ComputerUsePlatform = 'macos' | 'windows' | 'unsupported';

export function detectPlatform(nodePlatform: NodeJS.Platform = process.platform): ComputerUsePlatform {
  switch (nodePlatform) {
    case 'darwin':
      return 'macos';
    case 'win32':
      return 'windows';
    default:
      return 'unsupported';
  }
}

export function isPlatformSupported(nodePlatform: NodeJS.Platform = process.platform): boolean {
  return detectPlatform(nodePlatform) !== 'unsupported';
}
