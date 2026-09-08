import { BlockList, isIP } from 'node:net';

export function isNonPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 6) {
    const global = new BlockList();
    global.addSubnet('2000::', 3, 'ipv6');
    const reserved = new BlockList();
    reserved.addSubnet('2001::', 23, 'ipv6');
    reserved.addSubnet('2001:db8::', 32, 'ipv6');
    reserved.addSubnet('2002::', 16, 'ipv6');
    return !global.check(address, 'ipv6') || reserved.check(address, 'ipv6');
  }
  if (family !== 4) return true;
  const blocked = new BlockList();
  for (const [network, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.168.0.0', 16],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
  ] as const)
    blocked.addSubnet(network, prefix, 'ipv4');
  return blocked.check(address, 'ipv4');
}
