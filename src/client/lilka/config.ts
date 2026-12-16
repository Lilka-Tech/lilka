import { env } from './lib/env';

/**
 * Read the dynamic local server origin the Electron main process injected via
 * preload. In packaged desktop builds this points at the exact (dynamic) port
 * the backend bound to, so the renderer never depends on a fixed port.
 */
function readElectronLocalServerUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const url = window.electronAPI?.localServerUrl;
  return typeof url === 'string' && url.length > 0 ? url : null;
}

export function resolvePlatformTrpcUrl(
  configuredUrl?: string,
  desktopOrigin = typeof window === 'undefined' ? undefined : window.electronAPI?.platformApiOrigin,
): string {
  return desktopOrigin ? `${desktopOrigin}/trpc` : configuredUrl || '/api/trpc';
}

export function resolveLocalTrpcUrl(
  configuredUrl?: string,
  protocol = typeof window === 'undefined' ? undefined : window.location.protocol,
  electronLocalServerUrl = readElectronLocalServerUrl(),
): string {
  // The dynamic Electron-provided origin wins over any build-baked default so
  // the renderer follows the backend to whatever port it actually bound to.
  if (electronLocalServerUrl) return `${electronLocalServerUrl.replace(/\/$/, '')}/trpc`;
  if (configuredUrl) return configuredUrl;
  return protocol === 'file:' ? 'http://127.0.0.1:3000/trpc' : '/trpc';
}

export function resolveCodingAgentsRestOrigin(
  configuredUrl = config.codingAgentsUrl,
  location = typeof window === 'undefined' ? undefined : window.location,
): string {
  if (!location) return 'http://127.0.0.1:3003';
  if (location.protocol === 'file:' && configuredUrl.startsWith('/')) return 'http://127.0.0.1:3003';
  return new URL(configuredUrl, location.href).origin;
}

export function resolveApiRestOrigin(configuredUrl = API_URL, location = typeof window === 'undefined' ? undefined : window.location): string {
  if (!location) return 'http://127.0.0.1:3001';
  if (location.protocol === 'file:' && configuredUrl.startsWith('/')) return 'http://127.0.0.1:3001';
  return new URL(configuredUrl, location.href).origin;
}

export const LILKA_WEBSITE_PRODUCTION_URL = 'https://lilka.tech';
export const LILKA_WEBSITE_DEV_URL = 'http://localhost:5179';

export function resolveLilkaWebsiteUrl(isDev = Boolean(env.DEV), location = typeof window === 'undefined' ? undefined : window.location): string {
  if (isDev) return LILKA_WEBSITE_DEV_URL;
  if (location && location.protocol !== 'file:' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    return LILKA_WEBSITE_DEV_URL;
  }
  return LILKA_WEBSITE_PRODUCTION_URL;
}

/** Route local REST requests to the same dynamic desktop server as tRPC. */
export function resolveLocalApiUrl(path: string, trpcUrl = config.trpcUrl): string {
  if (!trpcUrl.startsWith('http')) return path;
  return `${new URL(trpcUrl).origin}${path}`;
}

const TRPC_URL = resolveLocalTrpcUrl(env.VITE_TRPC_URL);
const API_URL = resolvePlatformTrpcUrl(env.VITE_API_URL);
const CODING_AGENTS_URL = resolvePlatformTrpcUrl(
  env.VITE_CODING_AGENTS_URL || 'http://127.0.0.1:3003/trpc',
  typeof window === 'undefined' ? undefined : window.electronAPI?.codingAgentsApiOrigin,
);

export const config = {
  trpcUrl: TRPC_URL,
  apiUrl: API_URL,
  codingAgentsUrl: CODING_AGENTS_URL,
} as const;

export type Config = typeof config;
