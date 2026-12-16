import type { WebContents } from 'electron';
import { ensureCdpAttached, ensureCdpDomain, sendCdpCommand } from './work-browser-cdp';

export type WorkBrowserEmulationPreset = 'desktop' | 'mobile_iphone' | 'mobile_android' | 'tablet_ipad';

export type WorkBrowserEmulateOptions = {
  preset?: WorkBrowserEmulationPreset;
  viewport?: { width: number; height: number; deviceScaleFactor?: number; mobile?: boolean; hasTouch?: boolean };
  colorScheme?: 'light' | 'dark' | 'no-preference';
  reducedMotion?: 'reduce' | 'no-preference';
  offline?: boolean;
  latencyMs?: number;
  downloadKbps?: number;
  uploadKbps?: number;
  geolocation?: { latitude: number; longitude: number; accuracy?: number } | null;
  timezoneId?: string;
  locale?: string;
  userAgent?: string;
  reset?: boolean;
};

const PRESETS: Record<
  WorkBrowserEmulationPreset,
  { width: number; height: number; deviceScaleFactor: number; mobile: boolean; hasTouch: boolean; userAgent?: string }
> = {
  desktop: { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, hasTouch: false },
  mobile_iphone: {
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    mobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  mobile_android: {
    width: 412,
    height: 915,
    deviceScaleFactor: 2.625,
    mobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  tablet_ipad: {
    width: 820,
    height: 1180,
    deviceScaleFactor: 2,
    mobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
};

export async function applyWorkBrowserEmulation(wc: WebContents, options: WorkBrowserEmulateOptions = {}): Promise<Record<string, unknown>> {
  const attached = await ensureCdpAttached(wc);
  if (!attached) {
    throw Object.assign(new Error('CDP session is unavailable for emulation'), { code: 'cdp_unavailable' });
  }

  if (options.reset) {
    await sendCdpCommand(wc, 'Emulation.clearDeviceMetricsOverride', {}).catch(() => undefined);
    await sendCdpCommand(wc, 'Emulation.setEmulatedMedia', { features: [] }).catch(() => undefined);
    await sendCdpCommand(wc, 'Emulation.clearGeolocationOverride', {}).catch(() => undefined);
    await sendCdpCommand(wc, 'Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => undefined);
    await ensureCdpDomain(wc, 'Network').catch(() => false);
    await sendCdpCommand(wc, 'Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    }).catch(() => undefined);
    return { reset: true };
  }

  const applied: string[] = [];
  const presetSpec = options.preset ? PRESETS[options.preset] : undefined;
  const vp = options.viewport ?? (presetSpec ? { ...presetSpec } : undefined);

  if (vp) {
    const width = Math.max(200, Math.min(3840, Math.trunc(vp.width)));
    const height = Math.max(200, Math.min(2160, Math.trunc(vp.height)));
    await sendCdpCommand(wc, 'Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: vp.deviceScaleFactor ?? 1,
      mobile: Boolean(vp.mobile),
    });
    if (vp.hasTouch !== undefined) {
      await sendCdpCommand(wc, 'Emulation.setTouchEmulationEnabled', { enabled: Boolean(vp.hasTouch) });
    }
    applied.push(`viewport:${width}x${height}`);
  }

  const ua = options.userAgent?.trim() || presetSpec?.userAgent;
  if (ua) {
    await sendCdpCommand(wc, 'Emulation.setUserAgentOverride', { userAgent: ua });
    applied.push('userAgent');
  }

  if (options.colorScheme || options.reducedMotion) {
    const features: Array<{ name: string; value: string }> = [];
    if (options.colorScheme) features.push({ name: 'prefers-color-scheme', value: options.colorScheme });
    if (options.reducedMotion) features.push({ name: 'prefers-reduced-motion', value: options.reducedMotion });
    await sendCdpCommand(wc, 'Emulation.setEmulatedMedia', { features });
    applied.push('media');
  }

  if (options.offline !== undefined || options.latencyMs !== undefined || options.downloadKbps !== undefined || options.uploadKbps !== undefined) {
    await ensureCdpDomain(wc, 'Network');
    await sendCdpCommand(wc, 'Network.emulateNetworkConditions', {
      offline: Boolean(options.offline),
      latency: Math.max(0, options.latencyMs ?? 0),
      downloadThroughput: options.downloadKbps !== undefined ? Math.max(0, (options.downloadKbps * 1024) / 8) : -1,
      uploadThroughput: options.uploadKbps !== undefined ? Math.max(0, (options.uploadKbps * 1024) / 8) : -1,
    });
    applied.push('networkConditions');
  }

  if (options.geolocation === null) {
    await sendCdpCommand(wc, 'Emulation.clearGeolocationOverride', {});
    applied.push('geolocation:cleared');
  } else if (options.geolocation) {
    await sendCdpCommand(wc, 'Emulation.setGeolocationOverride', {
      latitude: options.geolocation.latitude,
      longitude: options.geolocation.longitude,
      accuracy: options.geolocation.accuracy ?? 50,
    });
    applied.push('geolocation');
  }

  if (options.timezoneId) {
    await sendCdpCommand(wc, 'Emulation.setTimezoneOverride', { timezoneId: options.timezoneId });
    applied.push(`timezone:${options.timezoneId}`);
  }

  if (options.locale) {
    await sendCdpCommand(wc, 'Emulation.setLocaleOverride', { locale: options.locale });
    applied.push(`locale:${options.locale}`);
  }

  return { applied };
}
