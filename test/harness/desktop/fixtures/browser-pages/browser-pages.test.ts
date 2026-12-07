import { expect, test } from 'bun:test';
import { createGuestLifecycleFixture } from './index.mjs';

test('SC09/SC31 loopback documents, held download, real WAV and bounded cleanup', async () => {
  const fixture = await createGuestLifecycleFixture();
  try {
    expect(new URL(fixture.origin).hostname).toBe('127.0.0.1');
    const page = await fetch(fixture.origin + '/C');
    expect(await page.text()).toContain('HARNESS_GUEST_C');
    const tone = await fetch(fixture.origin + '/tone.wav');
    const wav = Buffer.from(await tone.arrayBuffer());
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.length).toBeLessThan(16384);
    const download = await fetch(fixture.origin + '/download');
    expect(download.headers.get('content-disposition')).toContain('synthetic-guest-download.bin');
    expect(fixture.snapshot().downloads).toBe(1);
    fixture.releaseDownloads();
    expect((await download.arrayBuffer()).byteLength).toBe(65536);
    for (let n = 0; n < 270; n++) await (await fetch(fixture.origin + '/A')).text();
    expect(fixture.snapshot().requests).toHaveLength(256);
  } finally {
    await fixture.close();
  }
  expect(fixture.snapshot()).toMatchObject({ closed: true, downloads: 0, activeResponses: 0 });
});
