import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

function isPrivateIp(ip: string): boolean {
  if (ip === '::1' || ip === '0.0.0.0' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) return true;
  const v4 = ip
    .replace(/^::ffff:/, '')
    .split('.')
    .map(Number);
  if (v4.length !== 4 || v4.some(Number.isNaN)) return false;
  return (
    v4[0] === 10 ||
    v4[0] === 127 ||
    v4[0] === 0 ||
    (v4[0] === 169 && v4[1] === 254) ||
    (v4[0] === 172 && v4[1] >= 16 && v4[1] <= 31) ||
    (v4[0] === 192 && v4[1] === 168)
  );
}

/** Blocks loopback, link-local, and RFC1918 destinations before outbound HTTP to configured providers. */
export async function assertPublicHostname(hostname: string): Promise<void> {
  const normalized = hostname.toLowerCase().replace(/\.$/, '');
  if (!normalized || normalized === 'localhost') {
    throw new Error('Requests to localhost or loopback addresses are not allowed');
  }
  if (normalized.endsWith('.local') || normalized.endsWith('.internal')) {
    throw new Error('Requests to local/internal hostnames are not allowed');
  }
  const addresses = isIP(normalized) ? [{ address: normalized }] : await lookup(normalized, { all: true, verbatim: true });
  if (addresses.length === 0) {
    throw new Error('Could not resolve hostname');
  }
  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      throw new Error(`Requests to private or metadata IP addresses (${address}) are not allowed`);
    }
  }
}

export function isAllowedPublicResultUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (!url.hostname.trim()) return false;
    return true;
  } catch {
    return false;
  }
}
