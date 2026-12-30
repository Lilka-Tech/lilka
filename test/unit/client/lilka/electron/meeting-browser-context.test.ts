import { describe, expect, it } from 'bun:test';
import { parseMeetingBrowserProbeOutput, probeMeetingBrowserContext } from '@/client/lilka/electron/ambient/meeting-browser-context';
import { matchCallService } from '@/shared/models/meeting-catalog';

describe('meeting-browser-context', () => {
  it('parses matched meeting tab payloads and unmatched origin-only payloads safely', () => {
    expect(
      parseMeetingBrowserProbeOutput(JSON.stringify({ matched: true, url: 'https://meet.google.com/abc-defg-hij?authuser=0', title: 'Sprint Sync' })),
    ).toEqual({
      browserUrl: 'https://meet.google.com/abc-defg-hij?authuser=0',
      windowTitle: 'Sprint Sync',
    });

    const unmatched = parseMeetingBrowserProbeOutput(JSON.stringify({ matched: false, origin: 'https://github.com/org/repo/issues/1' }));
    expect(unmatched).toEqual({
      browserUrl: 'https://github.com',
      windowTitle: null,
    });
    expect(matchCallService({ bundleId: 'com.google.Chrome', browserUrl: unmatched.browserUrl })).toBeNull();

    expect(parseMeetingBrowserProbeOutput(JSON.stringify({ matched: true, url: 'javascript:alert(1)', title: 'Bad' }))).toEqual({
      browserUrl: null,
      windowTitle: 'Bad',
    });
  });

  it('normalizes helper bundle IDs, detects background tabs, and fails open on errors or unsupported browsers', async () => {
    const calls: string[][] = [];
    const mockRun = async (_file: string, args: string[]) => {
      calls.push(args);
      return {
        stdout: JSON.stringify({ matched: true, url: 'https://meet.google.com/xyz-abcd-efg', title: 'Meet – Weekly Review' }),
        stderr: '',
      };
    };

    const result = await probeMeetingBrowserContext({ bundleId: 'company.thebrowser.browser.helper', appName: 'Dia' }, mockRun as never);
    expect(result).toEqual({
      browserUrl: 'https://meet.google.com/xyz-abcd-efg',
      windowTitle: 'Meet – Weekly Review',
    });
    expect(calls[0]?.[4]).toBe('company.thebrowser.dia');

    const chromeResult = await probeMeetingBrowserContext({ bundleId: 'com.google.Chrome.helper.audio', appName: 'Chrome Helper' }, mockRun as never);
    expect(chromeResult.browserUrl).toBe('https://meet.google.com/xyz-abcd-efg');
    expect(calls[1]?.[4]).toBe('com.google.Chrome');

    // Firefox is not AppleScript-scriptable -> skips osascript
    calls.length = 0;
    expect(await probeMeetingBrowserContext({ bundleId: 'org.mozilla.firefox', appName: 'Firefox' }, mockRun as never)).toEqual({
      browserUrl: null,
      windowTitle: null,
    });
    expect(calls).toHaveLength(0);

    // Automation error / timeout fails open cleanly
    const failingRun = async () => {
      throw new Error('Not authorized to send Apple events');
    };
    expect(await probeMeetingBrowserContext({ bundleId: 'com.apple.WebKit.GPU', appName: 'Safari' }, failingRun as never)).toEqual({
      browserUrl: null,
      windowTitle: null,
    });
  });
});
