import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ComputerUsePlatform } from '../platform';
import type { AccessibilityTreeResult, ScreenshotCapture } from '../types';
import type { AccessibilityProvider } from './accessibility.provider';

type ExecFileAsync = (file: string, args: string[], options?: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;

/**
 * Perception for the Computer Use harness: screenshots and the accessibility
 * tree. The AX tree is the *primary* driver (structured, precise); the
 * screenshot is the fallback when AX is unavailable or the model needs pixels.
 *
 * Screenshot capture is OS-specific:
 *  - macOS: the native `screencapture` binary (one PNG per display).
 *  - Windows: a PowerShell one-liner using System.Windows.Forms to grab the
 *    virtual screen. (Electron's desktopCapturer lives in the main process and
 *    is used by the renderer; the server-side tool uses a native path.)
 */
export class PerceptionService {
  constructor(
    private readonly platform: ComputerUsePlatform,
    private readonly execFileAsync: ExecFileAsync,
    private readonly accessibility: AccessibilityProvider,
  ) {}

  /** Primary perception path: normalized accessibility tree. Never throws. */
  getAccessibilityTree(appName: string | undefined, maxDepth: number): Promise<AccessibilityTreeResult> {
    return this.accessibility.getTree(appName, maxDepth);
  }

  /** Fallback perception path: pixel screenshots of every display. */
  async screenshot(): Promise<ScreenshotCapture[]> {
    const dirPath = await mkdtemp(join(tmpdir(), 'lilka-screenshot-'));
    try {
      if (this.platform === 'macos') {
        await this.captureMac(dirPath);
      } else if (this.platform === 'windows') {
        await this.captureWindows(dirPath);
      } else {
        throw new Error(`Screenshots are not supported on this platform`);
      }

      const fileNames = (await readdir(dirPath)).filter((f) => f.toLowerCase().endsWith('.png')).sort((a, b) => a.localeCompare(b));
      if (fileNames.length === 0) {
        throw new Error('Screen capture completed without producing a PNG file');
      }

      const captures: ScreenshotCapture[] = [];
      for (const [index, fileName] of fileNames.entries()) {
        const buffer = await readFile(join(dirPath, fileName));
        captures.push({
          type: 'image',
          mimeType: 'image/png',
          data: buffer.toString('base64'),
          displayIndex: index,
          fileName,
        });
      }
      return captures;
    } finally {
      await rm(dirPath, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async captureMac(dirPath: string): Promise<void> {
    const targetPath = join(dirPath, 'screen.png');
    await this.execFileAsync('screencapture', ['-x', '-t', 'png', targetPath]);
  }

  private async captureWindows(dirPath: string): Promise<void> {
    const targetPath = join(dirPath, 'screen.png');
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
      '$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)',
      '$g = [System.Drawing.Graphics]::FromImage($bmp)',
      '$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
      `$bmp.Save('${targetPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`,
      '$g.Dispose(); $bmp.Dispose()',
    ].join('; ');
    await this.execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
  }
}
