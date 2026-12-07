import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { desktopCapturer, nativeImage } from 'electron';

const execute = promisify(execFile);
type Image = { isEmpty(): boolean; toPNG(): Buffer };
type Source = { id: string; name: string; thumbnail: Image };
export type HistoryCapturePorts = {
  platform: string;
  enumerate(options: { types: Array<'window' | 'screen'>; thumbnailSize: { width: number; height: number }; fetchWindowIcons: boolean }): Promise<Source[]>;
  windowImage?(id: string, size: { width: number; height: number }): Promise<Image>;
};
/** Enumeration collects no thumbnails when the OS can capture the selected window directly. */
export async function selectedHistoryCapture(surfaceId: string, ports: HistoryCapturePorts): Promise<Source | null> {
  const window = surfaceId.startsWith('window:');
  const direct = window && ports.platform === 'darwin' && ports.windowImage;
  const size = { width: 1600, height: 1000 };
  const sources = await ports.enumerate({
    types: [window ? 'window' : 'screen'],
    thumbnailSize: direct ? { width: 0, height: 0 } : size,
    fetchWindowIcons: false,
  });
  const source = sources.find((item) => item.id === surfaceId);
  if (!source) return null;
  const windowImage = ports.windowImage;
  if (!direct || !windowImage) return source;
  return { ...source, thumbnail: await windowImage(surfaceId, size) };
}
export function historyCapturePorts(dataDirectory: string): HistoryCapturePorts {
  return {
    platform: process.platform,
    enumerate: (options) => desktopCapturer.getSources(options),
    async windowImage(id, size) {
      const match = /^window:(\d+):\d+$/.exec(id);
      if (!match) throw new Error('HISTORY_CAPTURE_WINDOW_ID_INVALID');
      const parent = path.join(dataDirectory, 'history-capture-temporary');
      await mkdir(parent, { recursive: true, mode: 0o700 });
      const directory = await mkdtemp(path.join(parent, 'frame-'));
      const destination = path.join(directory, 'frame.png');
      try {
        await execute('/usr/sbin/screencapture', ['-x', '-o', '-l', match[1], '-t', 'png', destination], { timeout: 5000, maxBuffer: 4096 });
        const info = await stat(destination);
        if (info.size > 8 * 1024 * 1024) throw new Error('HISTORY_CAPTURE_IMAGE_BYTE_BUDGET');
        const bytes = await readFile(destination);
        if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 32_000_000)
          throw new Error('HISTORY_CAPTURE_IMAGE_PIXEL_BUDGET');
        const image = nativeImage.createFromBuffer(bytes);
        const actual = image.getSize();
        const scale = Math.min(1, size.width / actual.width, size.height / actual.height);
        return scale < 1
          ? image.resize({
              width: Math.max(1, Math.round(actual.width * scale)),
              height: Math.max(1, Math.round(actual.height * scale)),
              quality: 'best',
            })
          : image;
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
