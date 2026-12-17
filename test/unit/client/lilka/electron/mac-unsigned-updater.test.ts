import { describe, expect, it } from 'bun:test';
import { buildMacSwapArgs, hasSignedMacDeveloperId, resolveMacAppBundlePath } from '@/shared/desktop/mac-unsigned-updater';

describe('mac-unsigned-updater', () => {
  it('resolves the enclosing .app bundle path from the Electron executable path', () => {
    expect(resolveMacAppBundlePath('/Applications/Lilka.app/Contents/MacOS/Lilka')).toBe('/Applications/Lilka.app');
    expect(resolveMacAppBundlePath('/Users/dev/Custom Folder/Lilka.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper')).toBe(
      '/Users/dev/Custom Folder/Lilka.app/Contents/Frameworks/Helper.app',
    );
    expect(resolveMacAppBundlePath('/usr/local/bin/bun')).toBeNull();
  });

  it('distinguishes Apple Developer ID signatures from ad-hoc/unsigned builds', () => {
    expect(
      hasSignedMacDeveloperId('/Applications/Lilka.app', () => ({
        status: 0,
        stderr: 'Signature=adhoc\nTeamIdentifier=not set\n',
      })),
    ).toBe(false);

    expect(
      hasSignedMacDeveloperId('/Applications/Lilka.app', () => ({
        status: 1,
        stderr: 'code object is not signed at all',
      })),
    ).toBe(false);

    expect(
      hasSignedMacDeveloperId('/Applications/Lilka.app', () => ({
        status: 0,
        stderr: 'Authority=Developer ID Application: Lilka Tech (ABC123XYZ9)\nTeamIdentifier=ABC123XYZ9\n',
      })),
    ).toBe(true);
  });

  it('passes all swap paths as positional argv arguments without shell interpolation', () => {
    const args = buildMacSwapArgs({
      pid: 4242,
      extractedAppPath: "/tmp/lilka-update/O'Hare/Lilka.app",
      targetAppPath: '/Applications/Lilka.app',
      stagingDir: '/tmp/lilka-update',
    });

    expect(args[0]).toBe('-c');
    expect(args[1]).toContain('mv "$BACKUP" "$TARGET"');
    expect(args[1]).toContain('open -n "$TARGET"');
    expect(args[1]).not.toContain("O'Hare");
    expect(args[3]).toBe('4242');
    expect(args[4]).toBe("/tmp/lilka-update/O'Hare/Lilka.app");
    expect(args[5]).toBe('/Applications/Lilka.app');
    expect(args[6]).toBe('/Applications/.Lilka.app.backup-4242');
    expect(args[7]).toBe('/tmp/lilka-update');
  });
});
