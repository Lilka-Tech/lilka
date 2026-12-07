import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const IPV4_BLOCKS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
] as const;

const IPV6_BLOCKS = [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const;

const privateV4 = new BlockList();
for (const [address, prefix] of IPV4_BLOCKS) privateV4.addSubnet(address, prefix, 'ipv4');
const privateV6 = new BlockList();
for (const [address, prefix] of IPV6_BLOCKS) privateV6.addSubnet(address, prefix, 'ipv6');

/** Normalizes IPv4-mapped IPv6 (`::ffff:127.0.0.1` and `::ffff:7f00:1`) to dotted IPv4. */
function mappedIpv4(ip: string): string | null {
  const normalized = ip.toLowerCase();
  const dotted = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];
  const hex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!hex) return null;
  const high = Number.parseInt(hex[1], 16);
  const low = Number.parseInt(hex[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

function isPrivateIp(ip: string): boolean {
  const mapped = mappedIpv4(ip);
  if (mapped) return privateV4.check(mapped, 'ipv4');
  return isIP(ip) === 6 ? privateV6.check(ip, 'ipv6') : privateV4.check(ip, 'ipv4');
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
