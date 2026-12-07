import { expect, mock, test } from 'bun:test';

mock.module('electron', () => ({ desktopCapturer: { getSources: async () => [] }, nativeImage: {} }));
const { selectedHistoryCapture } = await import('@/client/lilka/electron/history-selected-capture');
test('N02 selected macOS window enumerates zero thumbnails and captures only selected identity', async () => {
  const calls: any[] = [];
  const captures: string[] = [];
  const image = { isEmpty: () => false, toPNG: () => Buffer.from('fixture-pixels') };
  const ports = {
    platform: 'darwin',
    enumerate: async (options: any) => {
      calls.push(options);
      return Array.from({ length: 100 }, (_, i) => ({ id: `window:${i}:0`, name: `Fixture ${i}`, thumbnail: image }));
    },
    windowImage: async (id: string) => {
      captures.push(id);
      return image;
    },
  };
  const result = await selectedHistoryCapture('window:42:0', ports);
  expect(result?.id).toBe('window:42:0');
  expect(calls[0].thumbnailSize).toEqual({ width: 0, height: 0 });
  expect(calls[0].fetchWindowIcons).toBe(false);
  expect(captures).toEqual(['window:42:0']);
  expect(await selectedHistoryCapture('window:101:0', ports)).toBeNull();
  expect(captures).toHaveLength(1);
  const linux = { ...ports, platform: 'linux' };
  await selectedHistoryCapture('window:2:0', linux);
  expect(calls.at(-1).thumbnailSize).toEqual({ width: 1600, height: 1000 });
  expect(captures).toHaveLength(1);
});
